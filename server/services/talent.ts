// Domain C: Talent management.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import { departments, employees, positions, reviewCycles, talentAssessments, talentFrameworks, talentPoolMembers, talentPools, talentReviewSessions } from "@/db/schema";
import { DomainError } from "@/domain/performance";
import { assertPoolEligibility, assertPotentialEvidence, BOX_LABELS, boxMovement, placeOnGrid, validateFramework } from "@/domain/talent";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertEmployeeAccess, assertNotSelfApproval, requirePermission, visibleEmployeeIds } from "../rbac";
import { latestFinalizedReview } from "./performance";
import { first } from "./shared";

const uuid = z.string().uuid();

// ---------- Frameworks (configurable 9-box criteria) ----------

export const frameworkInput = z.object({
  name: z.string().trim().min(3).max(120),
  performanceMediumMin: z.number(),
  performanceHighMin: z.number(),
  potentialMediumMin: z.number(),
  potentialHighMin: z.number(),
  potentialCriteria: z
    .array(z.object({ key: z.string().trim().regex(/^[a-z_]{2,40}$/), label: z.string().trim().min(2).max(120), labelAr: z.string().trim().max(120).optional(), weight: z.number().min(0).max(1) }))
    .min(1)
    .max(12),
});

export async function activeFramework(db: Executor, ctx: Ctx) {
  const [f] = await db
    .select()
    .from(talentFrameworks)
    .where(and(eq(talentFrameworks.orgId, ctx.orgId), eq(talentFrameworks.isActive, true)))
    .orderBy(desc(talentFrameworks.createdAt))
    .limit(1);
  return f ?? null;
}

/** Publishing a framework retires the previous one; old assessments keep their framework id. */
export async function publishFramework(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "pool.manage");
  const input = frameworkInput.parse(raw);
  validateFramework(input, 5);
  return db.transaction(async (tx) => {
    const prev = await activeFramework(tx, ctx);
    await tx.update(talentFrameworks).set({ isActive: false }).where(eq(talentFrameworks.orgId, ctx.orgId));
    const [row] = await tx.insert(talentFrameworks).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "talent.framework.publish", entityType: "talent_framework", entityId: row.id, before: prev, after: row });
    return row;
  });
}

// ---------- Assessments ----------

export const assessmentInput = z.object({
  employeeId: uuid,
  criteriaRatings: z.record(z.string(), z.number().int().min(1).max(5)),
  /** Evidence for each criterion, keyed like criteriaRatings. */
  criteriaEvidence: z.record(z.string(), z.string().trim().max(1000)).default({}),
  flightRisk: z.enum(["low", "medium", "high"]),
  impactOfLoss: z.enum(["low", "medium", "high"]),
  rationale: z.string().trim().min(30).max(4000),
});

/**
 * Submit a talent assessment. Performance is taken from the latest finalized
 * review (never typed in), potential from the framework criteria. The result
 * is "submitted"; it only drives talent decisions once approved by HR.
 */
export async function submitTalentAssessment(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "talent.assess");
  const input = assessmentInput.parse(raw);
  await assertEmployeeAccess(db, ctx, input.employeeId, { allowSelf: false });
  const framework = await activeFramework(db, ctx);
  if (!framework) throw new DomainError("no_framework", "Publish a talent framework before assessing potential.");
  const review = await latestFinalizedReview(db, ctx.orgId, input.employeeId);
  if (!review) throw new DomainError("no_performance", "The employee needs a finalized performance review before a talent assessment.");
  // Performance thresholds are defined on a 1–5 scale; normalise other scales.
  const perf = review.scaleMax === 5 ? review.finalRating! : Math.round(((review.finalRating! - 1) / (review.scaleMax - 1)) * 4 * 100 + 100) / 100;
  const placed = placeOnGrid(framework, perf, input.criteriaRatings);
  assertPotentialEvidence(framework.potentialCriteria, input.criteriaEvidence);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(talentAssessments)
      .values({
        orgId: ctx.orgId,
        employeeId: input.employeeId,
        frameworkId: framework.id,
        cycleId: review.cycleId,
        performanceRating: perf,
        sourceReviewId: review.id,
        criteriaRatings: input.criteriaRatings,
        criteriaEvidence: input.criteriaEvidence,
        ...placed,
        flightRisk: input.flightRisk,
        impactOfLoss: input.impactOfLoss,
        rationale: input.rationale,
        status: "submitted",
        assessedBy: ctx.userId,
      })
      .returning();
    await audit(tx, ctx, { action: "talent.assess", entityType: "talent_assessment", entityId: row.id, after: row, reason: input.rationale });
    return row;
  });
}

export async function decideTalentAssessment(db: DB, ctx: Ctx, assessmentId: string, raw: unknown) {
  requirePermission(ctx, "talent.decide");
  const input = z
    .object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().min(5).max(2000), sessionId: uuid.optional().nullable() })
    .parse(raw);
  const a = first(await db.select().from(talentAssessments).where(and(eq(talentAssessments.id, assessmentId), eq(talentAssessments.orgId, ctx.orgId))), "Assessment");
  if (input.sessionId) {
    const session = first(await db.select().from(talentReviewSessions).where(and(eq(talentReviewSessions.id, input.sessionId), eq(talentReviewSessions.orgId, ctx.orgId))), "Talent review session");
    if (session.status !== "in_progress") throw conflict("Decisions are recorded while the review session is in progress.");
  }
  if (a.status !== "submitted") throw conflict("This assessment has already been decided.");
  if (a.employeeId === ctx.employeeId) throw forbidden("You cannot decide your own talent assessment.");
  assertNotSelfApproval(ctx, a.assessedBy);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(talentAssessments)
      .set({ status: input.decision, decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: input.note, reviewSessionId: input.sessionId ?? null })
      .where(eq(talentAssessments.id, assessmentId))
      .returning();
    await audit(tx, ctx, { action: `talent.assessment.${input.decision}`, entityType: "talent_assessment", entityId: assessmentId, before: { status: a.status }, after: { status: input.decision }, reason: input.note });
    return row;
  });
}

/** 9-box: latest approved assessment per visible employee, plus pending submissions. */
export async function talentGrid(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "talent.view");
  const visible = await visibleEmployeeIds(db, ctx);
  const scope = visible === "all" ? [] : visible.filter((id) => id !== ctx.employeeId);
  if (visible !== "all" && scope.length === 0) return { framework: await activeFramework(db, ctx), placements: [], pending: [] };
  const rows = await db
    .select({
      a: talentAssessments,
      fullName: employees.fullName,
      fullNameAr: employees.fullNameAr,
      positionTitle: positions.title,
      positionTitleAr: positions.titleAr,
      departmentName: departments.name,
      departmentNameAr: departments.nameAr,
      cycleName: reviewCycles.name,
    })
    .from(talentAssessments)
    .innerJoin(employees, eq(employees.id, talentAssessments.employeeId))
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(reviewCycles, eq(reviewCycles.id, talentAssessments.cycleId))
    .where(and(eq(talentAssessments.orgId, ctx.orgId), ...(visible === "all" ? [] : [inArray(talentAssessments.employeeId, scope)])))
    .orderBy(desc(talentAssessments.createdAt));
  const flat = rows.map((r) => ({ ...r.a, fullName: r.fullName, fullNameAr: r.fullNameAr, positionTitle: r.positionTitle, positionTitleAr: r.positionTitleAr, departmentName: r.departmentName, departmentNameAr: r.departmentNameAr, cycleName: r.cycleName, boxLabel: BOX_LABELS[r.a.box] }));
  const latestApproved = new Map<string, (typeof flat)[number]>();
  for (const r of flat) if (r.status === "approved" && !latestApproved.has(r.employeeId)) latestApproved.set(r.employeeId, r);
  return {
    framework: await activeFramework(db, ctx),
    placements: [...latestApproved.values()],
    pending: flat.filter((r) => r.status === "submitted"),
  };
}

/** Full assessment history, each approved assessment annotated with its box movement. */
export async function talentHistory(db: Executor, ctx: Ctx, employeeId: string) {
  requirePermission(ctx, "talent.view");
  await assertEmployeeAccess(db, ctx, employeeId, { allowSelf: false });
  const rows = await db
    .select()
    .from(talentAssessments)
    .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.employeeId, employeeId)))
    .orderBy(asc(talentAssessments.createdAt));
  let prev: number | null = null;
  const out = rows.map((r) => {
    const movement = r.status === "approved" ? boxMovement(prev, r.box) : null;
    if (r.status === "approved") prev = r.box;
    return { ...r, movement };
  });
  return out.reverse();
}

// ---------- Pools ----------

export const poolInput = z.object({
  name: z.string().trim().min(3).max(120),
  nameAr: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  eligibleBoxes: z.array(z.number().int().min(1).max(9)).max(9),
});

export async function createPool(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "pool.manage");
  const input = poolInput.parse(raw);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(talentPools).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "pool.create", entityType: "talent_pool", entityId: row.id, after: row });
    return row;
  });
}

export async function listPools(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "talent.view");
  const pools = await db.select().from(talentPools).where(eq(talentPools.orgId, ctx.orgId)).orderBy(asc(talentPools.name));
  const visible = await visibleEmployeeIds(db, ctx);
  const members = pools.length
    ? await db
        .select({ m: talentPoolMembers, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
        .from(talentPoolMembers)
        .innerJoin(employees, eq(employees.id, talentPoolMembers.employeeId))
        .where(inArray(talentPoolMembers.poolId, pools.map((p) => p.id)))
    : [];
  const shown = members.filter((m) => visible === "all" || (visible.includes(m.m.employeeId) && m.m.employeeId !== ctx.employeeId));
  return pools.map((p) => ({
    ...p,
    members: shown.filter((m) => m.m.poolId === p.id).map((m) => ({ ...m.m, fullName: m.fullName, fullNameAr: m.fullNameAr })),
    approvedCount: members.filter((m) => m.m.poolId === p.id && m.m.status === "approved").length,
  }));
}

export const nominationInput = z.object({ employeeId: uuid, justification: z.string().trim().max(2000) });

/** Nominate into a pool. Requires an approved assessment in an eligible box; HR approves separately. */
export async function nominateToPool(db: DB, ctx: Ctx, poolId: string, raw: unknown) {
  requirePermission(ctx, "pool.nominate");
  const input = nominationInput.parse(raw);
  await assertEmployeeAccess(db, ctx, input.employeeId, { allowSelf: false });
  const pool = first(await db.select().from(talentPools).where(and(eq(talentPools.id, poolId), eq(talentPools.orgId, ctx.orgId))), "Talent pool");
  const [assessment] = await db
    .select()
    .from(talentAssessments)
    .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.employeeId, input.employeeId), eq(talentAssessments.status, "approved")))
    .orderBy(desc(talentAssessments.createdAt))
    .limit(1);
  if (!assessment) throw new DomainError("assessment_not_approved", "Pool nominations require an approved talent assessment.");
  assertPoolEligibility({ assessmentStatus: assessment.status, box: assessment.box, eligibleBoxes: pool.eligibleBoxes, justification: input.justification });
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(talentPoolMembers)
      .values({ orgId: ctx.orgId, poolId, employeeId: input.employeeId, assessmentId: assessment.id, justification: input.justification, nominatedBy: ctx.userId })
      .returning();
    await audit(tx, ctx, { action: "pool.nominate", entityType: "talent_pool", entityId: poolId, after: row, reason: input.justification });
    return row;
  });
}

export async function decidePoolMember(db: DB, ctx: Ctx, memberId: string, raw: unknown) {
  requirePermission(ctx, "pool.manage");
  const { decision, note } = z.object({ decision: z.enum(["approved", "rejected", "removed"]), note: z.string().trim().min(5).max(2000) }).parse(raw);
  const m = first(await db.select().from(talentPoolMembers).where(and(eq(talentPoolMembers.id, memberId), eq(talentPoolMembers.orgId, ctx.orgId))), "Pool member");
  if (decision === "removed" ? m.status !== "approved" : m.status !== "nominated") throw conflict("This nomination cannot take that decision now.");
  if (decision !== "removed") assertNotSelfApproval(ctx, m.nominatedBy);
  if (m.employeeId === ctx.employeeId) throw forbidden();
  return db.transaction(async (tx) => {
    const [row] = await tx.update(talentPoolMembers).set({ status: decision, decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(talentPoolMembers.id, memberId)).returning();
    await audit(tx, ctx, { action: `pool.member.${decision}`, entityType: "talent_pool", entityId: m.poolId, before: { status: m.status }, after: { status: decision, employeeId: m.employeeId }, reason: note });
    return row;
  });
}


export const poolUpdateInput = poolInput.partial().extend({ isActive: z.boolean().optional() });

export async function updatePool(db: DB, ctx: Ctx, poolId: string, raw: unknown) {
  requirePermission(ctx, "pool.manage");
  const input = poolUpdateInput.parse(raw);
  const before = first(await db.select().from(talentPools).where(and(eq(talentPools.id, poolId), eq(talentPools.orgId, ctx.orgId))), "Talent pool");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(talentPools).set(input).where(eq(talentPools.id, poolId)).returning();
    await audit(tx, ctx, { action: "pool.update", entityType: "talent_pool", entityId: poolId, before, after: row });
    return row;
  });
}
