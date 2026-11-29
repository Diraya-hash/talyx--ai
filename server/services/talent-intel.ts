// Priority 2: talent intelligence: review sessions, segmentation, critical
// talent, career paths, internal mobility and pipeline analytics.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  careerPaths,
  departments,
  employeeMoves,
  employees,
  idps,
  positions,
  readinessLevels,
  successionPlans,
  successorNominations,
  talentAssessments,
  talentPoolMembers,
  talentPools,
  talentReviewSessions,
} from "@/db/schema";
import { DomainError } from "@/domain/performance";
import { boxMovement, criticality, poolPipelineRisk, segmentOf, type Segment } from "@/domain/talent";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict } from "../errors";
import { assertEmployeeAccess, requirePermission, visibleEmployeeIds } from "../rbac";
import { assertRefs, first, getOrgEmployee, positionFit, positionOf } from "./shared";
import { successionOverview } from "./succession";

const uuid = z.string().uuid();

/** Latest approved assessment per employee in the caller's scope (subject excluded). */
async function approvedLatest(db: Executor, ctx: Ctx) {
  const visible = await visibleEmployeeIds(db, ctx);
  const rows = await db
    .select({ a: talentAssessments, fullName: employees.fullName, fullNameAr: employees.fullNameAr, departmentId: employees.departmentId, positionId: employees.positionId })
    .from(talentAssessments)
    .innerJoin(employees, eq(employees.id, talentAssessments.employeeId))
    .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.status, "approved"), eq(employees.status, "active")))
    .orderBy(desc(talentAssessments.createdAt));
  const seen = new Set<string>();
  return rows.filter((r) => {
    if (seen.has(r.a.employeeId)) return false;
    seen.add(r.a.employeeId);
    return (visible === "all" || visible.includes(r.a.employeeId)) && r.a.employeeId !== ctx.employeeId;
  });
}

// ---------- Talent review sessions ----------

export const sessionInput = z.object({
  name: z.string().trim().min(3).max(160),
  departmentId: uuid.optional().nullable(),
  cycleId: uuid.optional().nullable(),
  scheduledFor: z.string().date(),
  notes: z.string().trim().max(4000).optional().nullable(),
});

export async function createReviewSession(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "talent.decide");
  const input = sessionInput.parse(raw);
  await assertRefs(db, ctx, { department: input.departmentId, cycle: input.cycleId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(talentReviewSessions).values({ ...input, orgId: ctx.orgId, facilitatorUserId: ctx.userId }).returning();
    await audit(tx, ctx, { action: "talent.session.create", entityType: "talent_review_session", entityId: row.id, after: row });
    return row;
  });
}

async function loadSession(db: Executor, ctx: Ctx, id: string) {
  return first(await db.select().from(talentReviewSessions).where(and(eq(talentReviewSessions.id, id), eq(talentReviewSessions.orgId, ctx.orgId))), "Talent review session");
}

/** Submitted assessments in the session's scope (its department, or the whole organization). */
async function sessionQueue(db: Executor, ctx: Ctx, session: typeof talentReviewSessions.$inferSelect) {
  return db
    .select({ a: talentAssessments, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(talentAssessments)
    .innerJoin(employees, eq(employees.id, talentAssessments.employeeId))
    .where(
      and(
        eq(talentAssessments.orgId, ctx.orgId),
        eq(talentAssessments.status, "submitted"),
        ...(session.departmentId ? [eq(employees.departmentId, session.departmentId)] : [])
      )
    );
}

export async function advanceReviewSession(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "talent.decide");
  const { notes } = z.object({ notes: z.string().trim().max(4000).optional().nullable() }).parse(raw ?? {});
  const session = await loadSession(db, ctx, id);
  if (session.status === "closed") throw conflict("This session is already closed.");
  const next = session.status === "planned" ? "in_progress" : "closed";
  if (next === "closed") {
    const open = await sessionQueue(db, ctx, session);
    if (open.length) throw conflict(`${open.length} assessment(s) in scope still await a decision.`);
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(talentReviewSessions)
      .set({ status: next, ...(next === "closed" ? { closedAt: new Date() } : {}), ...(notes ? { notes } : {}) })
      .where(eq(talentReviewSessions.id, id))
      .returning();
    await audit(tx, ctx, { action: `talent.session.${next}`, entityType: "talent_review_session", entityId: id, before: { status: session.status }, after: { status: next } });
    return row;
  });
}

/** Sessions with their queue (open) or their decisions and box movements (closed / in progress). */
export async function listReviewSessions(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "talent.view");
  const sessions = await db
    .select({ s: talentReviewSessions, departmentName: departments.name, departmentNameAr: departments.nameAr })
    .from(talentReviewSessions)
    .leftJoin(departments, eq(departments.id, talentReviewSessions.departmentId))
    .where(eq(talentReviewSessions.orgId, ctx.orgId))
    .orderBy(desc(talentReviewSessions.scheduledFor));
  const ids = sessions.map((x) => x.s.id);
  const decided = ids.length
    ? await db
        .select({ a: talentAssessments, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
        .from(talentAssessments)
        .innerJoin(employees, eq(employees.id, talentAssessments.employeeId))
        .where(inArray(talentAssessments.reviewSessionId, ids))
    : [];
  const history = await db
    .select({ employeeId: talentAssessments.employeeId, box: talentAssessments.box, createdAt: talentAssessments.createdAt })
    .from(talentAssessments)
    .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.status, "approved")))
    .orderBy(asc(talentAssessments.createdAt));
  const visible = await visibleEmployeeIds(db, ctx);
  const canSee = (id: string) => (visible === "all" || visible.includes(id)) && id !== ctx.employeeId;
  return Promise.all(
    sessions.map(async ({ s, departmentName, departmentNameAr }) => {
      const queue = s.status === "closed" ? [] : (await sessionQueue(db, ctx, s)).filter((q) => canSee(q.a.employeeId));
      const decisions = decided
        .filter((d) => d.a.reviewSessionId === s.id && canSee(d.a.employeeId))
        .map((d) => {
          const prior = history.filter((h) => h.employeeId === d.a.employeeId && h.createdAt < d.a.createdAt).at(-1);
          return { ...d.a, fullName: d.fullName, fullNameAr: d.fullNameAr, movement: d.a.status === "approved" ? boxMovement(prior?.box ?? null, d.a.box) : null };
        });
      return { ...s, departmentName, departmentNameAr, queue: queue.map((q) => ({ ...q.a, fullName: q.fullName, fullNameAr: q.fullNameAr })), decisions };
    })
  );
}

// ---------- Segmentation and critical talent ----------

export async function talentSegmentation(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "talent.view");
  const latest = await approvedLatest(db, ctx);
  const depts = await db.select().from(departments).where(eq(departments.orgId, ctx.orgId));
  const segments: Record<Segment, number> = { top_talent: 0, high_potential: 0, high_performer: 0, core: 0, at_risk: 0 };
  const byDept = new Map<string, Record<Segment, number>>();
  for (const r of latest) {
    const seg = segmentOf(r.a.box);
    segments[seg]++;
    const k = r.departmentId ?? "none";
    const d = byDept.get(k) ?? { top_talent: 0, high_potential: 0, high_performer: 0, core: 0, at_risk: 0 };
    d[seg]++;
    byDept.set(k, d);
  }
  const boxes = Array.from({ length: 9 }, (_, i) => ({ box: i + 1, count: latest.filter((r) => r.a.box === i + 1).length }));
  return {
    assessed: latest.length,
    segments,
    boxes,
    byDepartment: [...byDept.entries()].map(([id, counts]) => {
      const d = depts.find((x) => x.id === id);
      return { departmentId: id, name: d?.name ?? "—", nameAr: d?.nameAr ?? null, counts };
    }),
  };
}

/**
 * Critical talent: people whose loss would hurt most (approved assessment with
 * high impact of loss), with retention risk, whether their own position has
 * ready-now cover, their pools and development status.
 */
export async function criticalTalent(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "talent.view");
  const latest = await approvedLatest(db, ctx);
  const critical = latest.filter((r) => criticality(r.a).critical);
  if (critical.length === 0) return [];
  const ids = critical.map((c) => c.a.employeeId);
  const pools = await db
    .select({ employeeId: talentPoolMembers.employeeId, name: talentPools.name, nameAr: talentPools.nameAr })
    .from(talentPoolMembers)
    .innerJoin(talentPools, eq(talentPools.id, talentPoolMembers.poolId))
    .where(and(inArray(talentPoolMembers.employeeId, ids), eq(talentPoolMembers.status, "approved")));
  const plans = await db.select({ employeeId: idps.employeeId, status: idps.status }).from(idps).where(and(inArray(idps.employeeId, ids), inArray(idps.status, ["draft", "submitted", "active"])));
  const coverage = await db
    .select({ positionId: successionPlans.positionId, status: successorNominations.status, readyNow: readinessLevels.countsAsReadyNow })
    .from(successorNominations)
    .innerJoin(successionPlans, eq(successionPlans.id, successorNominations.planId))
    .innerJoin(readinessLevels, eq(readinessLevels.id, successorNominations.readinessLevelId))
    .where(eq(successorNominations.orgId, ctx.orgId));
  const posTitles = await db.select({ id: positions.id, title: positions.title, titleAr: positions.titleAr }).from(positions).where(eq(positions.orgId, ctx.orgId));
  return critical
    .map((c) => {
      const crit = criticality(c.a);
      const cover = coverage.filter((x) => x.positionId === c.positionId && x.status === "approved" && x.readyNow).length;
      const pos = posTitles.find((p) => p.id === c.positionId);
      return {
        employeeId: c.a.employeeId,
        fullName: c.fullName,
        fullNameAr: c.fullNameAr,
        positionTitle: pos?.title ?? null,
        positionTitleAr: pos?.titleAr ?? null,
        box: c.a.box,
        flightRisk: c.a.flightRisk,
        retentionRisk: crit.retentionRisk,
        readyNowCover: cover,
        pools: pools.filter((p) => p.employeeId === c.a.employeeId).map((p) => ({ name: p.name, nameAr: p.nameAr })),
        hasDevelopmentPlan: plans.some((p) => p.employeeId === c.a.employeeId),
        assessmentId: c.a.id,
      };
    })
    .sort((a, b) => (b.retentionRisk === "high" ? 2 : b.retentionRisk ? 1 : 0) - (a.retentionRisk === "high" ? 2 : a.retentionRisk ? 1 : 0) || a.readyNowCover - b.readyNowCover);
}

// ---------- Career paths ----------

export const careerPathInput = z.object({
  fromPositionId: uuid,
  toPositionId: uuid,
  typicalYears: z.number().min(0).max(30).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function listCareerPaths(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db.select().from(careerPaths).where(eq(careerPaths.orgId, ctx.orgId));
}

export async function createCareerPath(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "pool.manage");
  const input = careerPathInput.parse(raw);
  if (input.fromPositionId === input.toPositionId) throw new DomainError("invalid_path", "A career path needs two different positions.");
  await positionOf(db, ctx.orgId, input.fromPositionId);
  await positionOf(db, ctx.orgId, input.toPositionId);
  const dup = await db.select({ id: careerPaths.id }).from(careerPaths).where(and(eq(careerPaths.fromPositionId, input.fromPositionId), eq(careerPaths.toPositionId, input.toPositionId)));
  if (dup.length) throw conflict("This career path already exists.");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(careerPaths).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "career_path.create", entityType: "career_path", entityId: row.id, after: row });
    return row;
  });
}

export async function deleteCareerPath(db: DB, ctx: Ctx, id: string) {
  requirePermission(ctx, "pool.manage");
  const before = first(await db.select().from(careerPaths).where(and(eq(careerPaths.id, id), eq(careerPaths.orgId, ctx.orgId))), "Career path");
  return db.transaction(async (tx) => {
    await tx.delete(careerPaths).where(eq(careerPaths.id, id));
    await audit(tx, ctx, { action: "career_path.delete", entityType: "career_path", entityId: id, before });
    return { ok: true };
  });
}

/**
 * Career options from the employee's current position, with readiness against
 * each next position's competency requirements.
 */
export async function careerOptions(db: Executor, ctx: Ctx, employeeId: string) {
  requirePermission(ctx, "org.view");
  await assertEmployeeAccess(db, ctx, employeeId);
  const emp = await getOrgEmployee(db, ctx, employeeId);
  if (!emp.positionId) return [];
  const next = await db.select().from(careerPaths).where(and(eq(careerPaths.orgId, ctx.orgId), eq(careerPaths.fromPositionId, emp.positionId)));
  return Promise.all(
    next.map(async (p) => {
      const pos = await positionOf(db, ctx.orgId, p.toPositionId);
      const fit = await positionFit(db, ctx.orgId, p.toPositionId, employeeId);
      const met = fit.filter((f) => f.currentLevel != null && f.currentLevel >= f.requiredLevel).length;
      return {
        path: p,
        position: { id: pos.id, title: pos.title, titleAr: pos.titleAr },
        fit: fit.length ? Math.round((met / fit.length) * 100) : null,
        gaps: fit.filter((f) => f.currentLevel == null || f.currentLevel < f.requiredLevel).map((f) => ({ competencyId: f.competencyId, name: f.name, nameAr: f.nameAr, current: f.currentLevel, required: f.requiredLevel })),
      };
    })
  );
}

// ---------- Internal mobility ----------

export const moveInput = z.object({
  employeeId: uuid,
  toPositionId: uuid,
  moveType: z.enum(["promotion", "lateral", "rotation", "demotion"]),
  effectiveDate: z.string().date(),
  notes: z.string().trim().min(10).max(2000),
});

/**
 * Record an internal move. Updates the employee's position (and department)
 * in the same transaction, and links the approved successor nomination when
 * the move fills a planned position, so succession hit rate is measurable.
 */
export async function recordMove(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "talent.decide");
  const input = moveInput.parse(raw);
  const emp = await getOrgEmployee(db, ctx, input.employeeId);
  if (emp.id === ctx.employeeId) throw conflict("You cannot record a move for yourself.");
  const to = await positionOf(db, ctx.orgId, input.toPositionId);
  if (!to.isActive) throw conflict("The target position is inactive.");
  if (emp.positionId === to.id) throw new DomainError("same_position", "The employee already holds this position.");
  const [nom] = await db
    .select({ id: successorNominations.id })
    .from(successorNominations)
    .innerJoin(successionPlans, eq(successionPlans.id, successorNominations.planId))
    .where(and(eq(successorNominations.employeeId, emp.id), eq(successionPlans.positionId, to.id), eq(successorNominations.status, "approved")));
  return db.transaction(async (tx) => {
    const [move] = await tx
      .insert(employeeMoves)
      .values({ ...input, orgId: ctx.orgId, fromPositionId: emp.positionId, nominationId: nom?.id ?? null, recordedBy: ctx.userId })
      .returning();
    await tx.update(employees).set({ positionId: to.id, departmentId: to.departmentId ?? emp.departmentId, updatedAt: new Date() }).where(eq(employees.id, emp.id));
    await audit(tx, ctx, { action: "talent.move", entityType: "employee", entityId: emp.id, before: { positionId: emp.positionId }, after: move, reason: input.notes });
    return move;
  });
}

export async function listMoves(db: Executor, ctx: Ctx, employeeId?: string) {
  requirePermission(ctx, "talent.view");
  const visible = await visibleEmployeeIds(db, ctx);
  const rows = await db
    .select({ m: employeeMoves, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(employeeMoves)
    .innerJoin(employees, eq(employees.id, employeeMoves.employeeId))
    .where(and(eq(employeeMoves.orgId, ctx.orgId), ...(employeeId ? [eq(employeeMoves.employeeId, employeeId)] : [])))
    .orderBy(desc(employeeMoves.effectiveDate));
  return rows.filter((r) => visible === "all" || visible.includes(r.m.employeeId)).map((r) => ({ ...r.m, fullName: r.fullName, fullNameAr: r.fullNameAr }));
}

export async function mobilityAnalytics(db: Executor, ctx: Ctx, sinceISO?: string) {
  requirePermission(ctx, "talent.view");
  const since = sinceISO ?? new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const moves = (await listMoves(db, ctx)).filter((m) => m.effectiveDate >= since);
  const byType: Record<string, number> = { promotion: 0, lateral: 0, rotation: 0, demotion: 0 };
  for (const m of moves) byType[m.moveType]++;
  const promotions = moves.filter((m) => m.moveType === "promotion");
  return {
    since,
    moves: moves.length,
    byType,
    /** Share of promotions that filled a position the person was an approved successor for. */
    successionHitRate: promotions.length ? Math.round((promotions.filter((m) => m.nominationId).length / promotions.length) * 100) : null,
  };
}

// ---------- Pipeline analytics ----------

/** Per talent pool: size, readiness and a transparent succession-risk score. */
export async function poolPipeline(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "succession.view");
  const pools = await db.select().from(talentPools).where(and(eq(talentPools.orgId, ctx.orgId), eq(talentPools.isActive, true)));
  const members = await db.select().from(talentPoolMembers).where(and(eq(talentPoolMembers.orgId, ctx.orgId), eq(talentPoolMembers.status, "approved")));
  const latest = await approvedLatest(db, ctx);
  const noms = await db
    .select({ employeeId: successorNominations.employeeId, readyNow: readinessLevels.countsAsReadyNow })
    .from(successorNominations)
    .innerJoin(readinessLevels, eq(readinessLevels.id, successorNominations.readinessLevelId))
    .where(and(eq(successorNominations.orgId, ctx.orgId), eq(successorNominations.status, "approved")));
  return pools
    .map((p) => {
      const m = members.filter((x) => x.poolId === p.id);
      const rows = m.map((x) => ({
        flightRisk: latest.find((l) => l.a.employeeId === x.employeeId)?.a.flightRisk ?? null,
        approvedNominations: noms.filter((n) => n.employeeId === x.employeeId).length,
        readyNowNominations: noms.filter((n) => n.employeeId === x.employeeId && n.readyNow).length,
      }));
      return { pool: { id: p.id, name: p.name, nameAr: p.nameAr }, ...poolPipelineRisk(rows) };
    })
    .sort((a, b) => b.score - a.score);
}

/** Pipeline for critical positions: readiness buckets per position (from the succession overview). */
export async function positionPipeline(db: Executor, ctx: Ctx) {
  const overview = await successionOverview(db, ctx);
  return overview.positions
    .filter((p) => p.criticality?.isCritical)
    .map((p) => ({
      positionId: p.position.id,
      title: p.position.title,
      titleAr: p.position.titleAr,
      risk: p.risk.level,
      buckets: overview.levels.map((l) => ({ code: l.code, label: l.label, labelAr: l.labelAr, count: p.successors.filter((s) => s.status === "approved" && s.readinessLevelId === l.id).length })),
      pending: p.coverage.pending,
    }));
}

