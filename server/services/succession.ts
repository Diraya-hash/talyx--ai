// Domain D: Succession planning.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  departments,
  employees,
  positionCriticality,
  positions,
  readinessLevels,
  successionPlans,
  successorAssessments,
  successorNominations,
  talentAssessments,
} from "@/db/schema";
import { DomainError } from "@/domain/performance";
import { assertReadinessEvidence, coverage, criticalityScore, vacancyRisk } from "@/domain/succession";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertNotSelfApproval, requirePermission } from "../rbac";
import { first, getOrgEmployee, positionFit, positionOf } from "./shared";

const uuid = z.string().uuid();

// ---------- Readiness scale ----------

export async function listReadinessLevels(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "succession.view");
  return db.select().from(readinessLevels).where(eq(readinessLevels.orgId, ctx.orgId)).orderBy(asc(readinessLevels.sortOrder));
}

export const readinessInput = z.object({
  levels: z
    .array(
      z.object({
        code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/),
        label: z.string().trim().min(2).max(80),
        labelAr: z.string().trim().max(80).optional().nullable(),
        countsAsReadyNow: z.boolean(),
        countsAsCoverage: z.boolean(),
      })
    )
    .min(2)
    .max(8),
});

/** Configure the readiness scale. Existing codes are updated in place so nominations keep their level. */
export async function configureReadiness(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const { levels } = readinessInput.parse(raw);
  if (!levels.some((l) => l.countsAsReadyNow)) throw new DomainError("invalid_scale", "One level must count as ready now.");
  return db.transaction(async (tx) => {
    const before = await tx.select().from(readinessLevels).where(eq(readinessLevels.orgId, ctx.orgId));
    for (const [i, l] of levels.entries()) {
      await tx
        .insert(readinessLevels)
        .values({ ...l, orgId: ctx.orgId, sortOrder: i })
        .onConflictDoUpdate({ target: [readinessLevels.orgId, readinessLevels.code], set: { ...l, sortOrder: i } });
    }
    await audit(tx, ctx, { action: "readiness.configure", entityType: "readiness_scale", before, after: levels });
    return tx.select().from(readinessLevels).where(eq(readinessLevels.orgId, ctx.orgId)).orderBy(asc(readinessLevels.sortOrder));
  });
}

// ---------- Position criticality ----------

export const criticalityInput = z.object({
  strategicImpact: z.number().int().min(1).max(5),
  talentScarcity: z.number().int().min(1).max(5),
  vacancyRisk: z.number().int().min(1).max(5),
  timeToFill: z.number().int().min(1).max(5),
  rationale: z.string().trim().min(10).max(2000),
});

export async function assessCriticality(db: DB, ctx: Ctx, positionId: string, raw: unknown) {
  requirePermission(ctx, "succession.manage");
  const input = criticalityInput.parse(raw);
  await positionOf(db, ctx.orgId, positionId);
  const result = criticalityScore(input);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(positionCriticality).values({ ...input, ...result, positionId, orgId: ctx.orgId, assessedBy: ctx.userId }).returning();
    await audit(tx, ctx, { action: "position.criticality", entityType: "position", entityId: positionId, after: row, reason: input.rationale });
    return row;
  });
}

async function latestCriticality(db: Executor, orgId: string) {
  const rows = await db
    .selectDistinctOn([positionCriticality.positionId])
    .from(positionCriticality)
    .where(eq(positionCriticality.orgId, orgId))
    .orderBy(positionCriticality.positionId, desc(positionCriticality.createdAt));
  return new Map(rows.map((r) => [r.positionId, r]));
}

// ---------- Plans & nominations ----------

export async function createPlan(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "succession.manage");
  const { positionId } = z.object({ positionId: uuid }).parse(raw);
  await positionOf(db, ctx.orgId, positionId);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(successionPlans).values({ orgId: ctx.orgId, positionId, ownerUserId: ctx.userId }).returning();
    await audit(tx, ctx, { action: "succession.plan.create", entityType: "succession_plan", entityId: row.id, after: row });
    return row;
  });
}

async function loadPlan(db: Executor, ctx: Ctx, planId: string) {
  requirePermission(ctx, "succession.view");
  return first(await db.select().from(successionPlans).where(and(eq(successionPlans.id, planId), eq(successionPlans.orgId, ctx.orgId))), "Succession plan");
}

export const nominateInput = z.object({
  employeeId: uuid,
  readinessLevelId: uuid,
  evidence: z.string().trim().max(2000),
});

/** One position can have many successors; one employee can be nominated for many positions. */
export async function nominateSuccessor(db: DB, ctx: Ctx, planId: string, raw: unknown) {
  requirePermission(ctx, "succession.manage");
  const input = nominateInput.parse(raw);
  assertReadinessEvidence(input.evidence);
  const plan = await loadPlan(db, ctx, planId);
  const emp = await getOrgEmployee(db, ctx, input.employeeId);
  if (emp.positionId === plan.positionId) throw new DomainError("is_incumbent", "The incumbent cannot be their own successor.");
  if (emp.id === ctx.employeeId) throw forbidden("You cannot nominate yourself as a successor.");
  first(await db.select().from(readinessLevels).where(and(eq(readinessLevels.id, input.readinessLevelId), eq(readinessLevels.orgId, ctx.orgId))), "Readiness level");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(successorNominations).values({ ...input, orgId: ctx.orgId, planId, nominatedBy: ctx.userId }).returning();
    await tx.insert(successorAssessments).values({ orgId: ctx.orgId, nominationId: row.id, readinessLevelId: input.readinessLevelId, evidence: input.evidence, assessedBy: ctx.userId });
    await audit(tx, ctx, { action: "succession.nominate", entityType: "succession_plan", entityId: planId, after: row, reason: input.evidence });
    return row;
  });
}

export async function decideNomination(db: DB, ctx: Ctx, nominationId: string, raw: unknown) {
  requirePermission(ctx, "succession.decide");
  const { decision, note } = z.object({ decision: z.enum(["approved", "rejected", "withdrawn"]), note: z.string().trim().min(5).max(2000) }).parse(raw);
  const n = first(await db.select().from(successorNominations).where(and(eq(successorNominations.id, nominationId), eq(successorNominations.orgId, ctx.orgId))), "Nomination");
  if (decision === "withdrawn" ? !["nominated", "approved"].includes(n.status) : n.status !== "nominated") {
    throw conflict("This nomination cannot take that decision now.");
  }
  if (decision !== "withdrawn") assertNotSelfApproval(ctx, n.nominatedBy);
  if (n.employeeId === ctx.employeeId) throw forbidden();
  return db.transaction(async (tx) => {
    const [row] = await tx.update(successorNominations).set({ status: decision, decidedBy: ctx.userId, decidedAt: new Date() }).where(eq(successorNominations.id, nominationId)).returning();
    await audit(tx, ctx, { action: `succession.nomination.${decision}`, entityType: "succession_plan", entityId: n.planId, before: { status: n.status }, after: { status: decision, employeeId: n.employeeId }, reason: note });
    return row;
  });
}

export async function reassessReadiness(db: DB, ctx: Ctx, nominationId: string, raw: unknown) {
  requirePermission(ctx, "succession.manage");
  const input = z.object({ readinessLevelId: uuid, evidence: z.string().trim().max(2000) }).parse(raw);
  assertReadinessEvidence(input.evidence);
  const n = first(await db.select().from(successorNominations).where(and(eq(successorNominations.id, nominationId), eq(successorNominations.orgId, ctx.orgId))), "Nomination");
  if (!["nominated", "approved"].includes(n.status)) throw conflict("Only open nominations can be reassessed.");
  first(await db.select().from(readinessLevels).where(and(eq(readinessLevels.id, input.readinessLevelId), eq(readinessLevels.orgId, ctx.orgId))), "Readiness level");
  return db.transaction(async (tx) => {
    await tx.insert(successorAssessments).values({ orgId: ctx.orgId, nominationId, readinessLevelId: input.readinessLevelId, evidence: input.evidence, assessedBy: ctx.userId });
    const [row] = await tx.update(successorNominations).set({ readinessLevelId: input.readinessLevelId }).where(eq(successorNominations.id, nominationId)).returning();
    await audit(tx, ctx, { action: "succession.readiness", entityType: "succession_plan", entityId: n.planId, before: { readinessLevelId: n.readinessLevelId }, after: { readinessLevelId: input.readinessLevelId }, reason: input.evidence });
    return row;
  });
}

export async function setEmergencySuccessor(db: DB, ctx: Ctx, planId: string, raw: unknown) {
  requirePermission(ctx, "succession.manage");
  const input = z.object({ employeeId: uuid.nullable(), notes: z.string().trim().max(2000).optional().nullable() }).parse(raw);
  const plan = await loadPlan(db, ctx, planId);
  if (input.employeeId) await getOrgEmployee(db, ctx, input.employeeId);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(successionPlans).set({ emergencySuccessorId: input.employeeId, emergencyNotes: input.notes ?? null }).where(eq(successionPlans.id, planId)).returning();
    await audit(tx, ctx, { action: "succession.emergency", entityType: "succession_plan", entityId: planId, before: { emergencySuccessorId: plan.emergencySuccessorId }, after: { emergencySuccessorId: input.employeeId } });
    return row;
  });
}

/** Full succession picture: every position with criticality, plan, successors, coverage and vacancy risk. */
export async function successionOverview(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "succession.view");
  const levels = await listReadinessLevels(db, ctx);
  const pos = await db
    .select({ p: positions, departmentName: departments.name, departmentNameAr: departments.nameAr })
    .from(positions)
    .leftJoin(departments, eq(departments.id, positions.departmentId))
    .where(and(eq(positions.orgId, ctx.orgId), eq(positions.isActive, true)))
    .orderBy(asc(positions.title));
  const crit = await latestCriticality(db, ctx.orgId);
  const plans = await db.select().from(successionPlans).where(eq(successionPlans.orgId, ctx.orgId));
  const noms = plans.length
    ? await db
        .select({ n: successorNominations, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
        .from(successorNominations)
        .innerJoin(employees, eq(employees.id, successorNominations.employeeId))
        .where(inArray(successorNominations.planId, plans.map((p) => p.id)))
    : [];
  const incumbents = await db
    .select({ id: employees.id, positionId: employees.positionId, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(employees)
    .where(and(eq(employees.orgId, ctx.orgId), eq(employees.status, "active")));
  const flight = await db
    .selectDistinctOn([talentAssessments.employeeId], { employeeId: talentAssessments.employeeId, flightRisk: talentAssessments.flightRisk })
    .from(talentAssessments)
    .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.status, "approved")))
    .orderBy(talentAssessments.employeeId, desc(talentAssessments.createdAt));
  const flightBy = new Map(flight.map((f) => [f.employeeId, f.flightRisk]));
  const levelBy = new Map(levels.map((l) => [l.id, l]));

  const rows = pos.map(({ p, departmentName, departmentNameAr }) => {
    const c = crit.get(p.id) ?? null;
    const plan = plans.find((x) => x.positionId === p.id) ?? null;
    const planNoms = plan ? noms.filter((n) => n.n.planId === plan.id) : [];
    const cov = coverage(planNoms.map((n) => n.n), levels);
    const incumbent = incumbents.find((e) => e.positionId === p.id) ?? null;
    const risk = vacancyRisk({
      isCritical: c?.isCritical ?? false,
      readyNow: cov.readyNow,
      pipeline: cov.pipeline,
      hasEmergencyCover: !!plan?.emergencySuccessorId,
      incumbentFlightRisk: incumbent ? (flightBy.get(incumbent.id) ?? null) : null,
    });
    return {
      position: p,
      departmentName,
      departmentNameAr,
      incumbent,
      criticality: c,
      plan,
      emergencySuccessor: plan?.emergencySuccessorId ? (incumbents.find((e) => e.id === plan.emergencySuccessorId) ?? null) : null,
      successors: planNoms
        .map((n) => ({ ...n.n, fullName: n.fullName, fullNameAr: n.fullNameAr, readiness: levelBy.get(n.n.readinessLevelId) ?? null }))
        .sort((a, b) => (a.readiness?.sortOrder ?? 99) - (b.readiness?.sortOrder ?? 99)),
      coverage: cov,
      risk,
    };
  });
  const critical = rows.filter((r) => r.criticality?.isCritical);
  return {
    levels,
    positions: rows,
    summary: {
      criticalPositions: critical.length,
      criticalWithPlan: critical.filter((r) => r.plan).length,
      criticalWithReadyNow: critical.filter((r) => r.coverage.readyNow > 0).length,
      coverageRate: critical.length ? Math.round((critical.filter((r) => r.coverage.readyNow > 0).length / critical.length) * 100) : null,
      atRisk: rows.filter((r) => r.criticality?.isCritical && (r.risk.level === "critical" || r.risk.level === "high")).length,
      pendingDecisions: noms.filter((n) => n.n.status === "nominated").length,
    },
  };
}

/** Successor detail with competency gaps against the target position. */
export async function nominationDetail(db: Executor, ctx: Ctx, nominationId: string) {
  requirePermission(ctx, "succession.view");
  const n = first(await db.select().from(successorNominations).where(and(eq(successorNominations.id, nominationId), eq(successorNominations.orgId, ctx.orgId))), "Nomination");
  const plan = await loadPlan(db, ctx, n.planId);
  const gaps = await positionFit(db, ctx.orgId, plan.positionId, n.employeeId);
  const history = await db
    .select({ s: successorAssessments, label: readinessLevels.label, labelAr: readinessLevels.labelAr })
    .from(successorAssessments)
    .innerJoin(readinessLevels, eq(readinessLevels.id, successorAssessments.readinessLevelId))
    .where(eq(successorAssessments.nominationId, nominationId))
    .orderBy(desc(successorAssessments.createdAt));
  return { nomination: n, plan, gaps, history: history.map((h) => ({ ...h.s, label: h.label, labelAr: h.labelAr })) };
}

/** Every position an employee is being considered for (HR view). */
export async function nominationsForEmployee(db: Executor, ctx: Ctx, employeeId: string) {
  requirePermission(ctx, "succession.view");
  await getOrgEmployee(db, ctx, employeeId);
  return employeeNominations(db, ctx.orgId, employeeId);
}

/** Internal (no permission check): used by the intelligence layer after its own checks. */
export async function employeeNominations(db: Executor, orgId: string, employeeId: string) {
  const rows = await db
    .select({ n: successorNominations, positionId: successionPlans.positionId, positionTitle: positions.title, positionTitleAr: positions.titleAr, label: readinessLevels.label, labelAr: readinessLevels.labelAr })
    .from(successorNominations)
    .innerJoin(successionPlans, eq(successionPlans.id, successorNominations.planId))
    .innerJoin(positions, eq(positions.id, successionPlans.positionId))
    .innerJoin(readinessLevels, eq(readinessLevels.id, successorNominations.readinessLevelId))
    .where(and(eq(successorNominations.orgId, orgId), eq(successorNominations.employeeId, employeeId)));
  return Promise.all(
    rows.map(async (r) => ({
      ...r.n,
      positionId: r.positionId,
      positionTitle: r.positionTitle,
      positionTitleAr: r.positionTitleAr,
      readinessLabel: r.label,
      readinessLabelAr: r.labelAr,
      gaps: await positionFit(db, orgId, r.positionId, employeeId),
    }))
  );
}
