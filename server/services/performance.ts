// Domain A: Performance management.

import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  calibrationAdjustments,
  competencies,
  competencyAssessments,
  employees,
  feedback,
  goals,
  improvementObjectives,
  improvementPlans,
  kpiMeasurements,
  kpis,
  performanceReviews,
  positionCompetencies,
  ratingScales,
  reviewCycles,
  reviewRatings,
} from "@/db/schema";
import {
  assertCycleTransition,
  assertReviewStep,
  DomainError,
  kpiAchievement,
  nextCycleStatus,
  overallRating,
  ratingDistribution,
  validateCalibration,
  validateGoalWeights,
  type CycleStatus,
} from "@/domain/performance";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertEmployeeAccess, can, isOrgWide, requirePermission, visibleEmployeeIds } from "../rbac";
import { assertRefs, first, getOrgEmployee, invalidReference } from "./shared";
import { scaleForCycle } from "./config";

const uuid = z.string().uuid();

// ---------- Cycles ----------

export const cycleInput = z
  .object({
    name: z.string().trim().min(3).max(120),
    periodStart: z.string().date(),
    periodEnd: z.string().date(),
    ratingScaleId: z.string().uuid().optional(),
    goalsWeight: z.number().min(0).max(1).default(0.6),
  })
  .refine((v) => v.periodEnd > v.periodStart, { message: "The period must end after it starts.", path: ["periodEnd"] });

export async function listCycles(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db.select().from(reviewCycles).where(eq(reviewCycles.orgId, ctx.orgId)).orderBy(desc(reviewCycles.periodStart));
}

export async function getCycle(db: Executor, ctx: Ctx, cycleId: string) {
  return first(
    await db
      .select()
      .from(reviewCycles)
      .where(and(eq(reviewCycles.id, cycleId), eq(reviewCycles.orgId, ctx.orgId))),
    "Review cycle"
  );
}

export async function createCycle(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "cycle.manage");
  const input = cycleInput.parse(raw);
  // The cycle's scale comes from a configured rating scale (default: the first active one).
  const scales = await db.select().from(ratingScales).where(and(eq(ratingScales.orgId, ctx.orgId), eq(ratingScales.isActive, true))).orderBy(asc(ratingScales.createdAt));
  const scale = input.ratingScaleId ? scales.find((x) => x.id === input.ratingScaleId) : scales[0];
  if (input.ratingScaleId && !scale) throw new DomainError("invalid_scale", "Unknown or inactive rating scale.");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(reviewCycles)
      .values({ ...input, orgId: ctx.orgId, ratingScaleId: scale?.id ?? null, ratingScaleMax: scale?.points.length ?? 5 })
      .returning();
    await audit(tx, ctx, { action: "cycle.create", entityType: "review_cycle", entityId: row.id, after: row });
    return row;
  });
}

/**
 * Move a cycle one stage forward. Entering "in_review" opens a review for
 * every active employee (reviewer = their manager). Closing requires every
 * review to be finalized, so no assessment is left half-done.
 */
export async function advanceCycle(db: DB, ctx: Ctx, cycleId: string) {
  requirePermission(ctx, "cycle.manage");
  const cycle = await getCycle(db, ctx, cycleId);
  const to = nextCycleStatus(cycle.status as CycleStatus);
  if (!to) throw new DomainError("invalid_transition", "This cycle is already closed.");
  assertCycleTransition(cycle.status as CycleStatus, to);

  return db.transaction(async (tx) => {
    if (to === "in_review") {
      const people = await tx
        .select({ id: employees.id, managerId: employees.managerId })
        .from(employees)
        .where(and(eq(employees.orgId, ctx.orgId), eq(employees.status, "active")));
      if (people.length) {
        await tx
          .insert(performanceReviews)
          .values(people.map((p) => ({ orgId: ctx.orgId, cycleId, employeeId: p.id, reviewerEmployeeId: p.managerId })))
          .onConflictDoNothing();
      }
    }
    if (to === "closed") {
      const open = await tx
        .select({ id: performanceReviews.id })
        .from(performanceReviews)
        .where(and(eq(performanceReviews.cycleId, cycleId), inArray(performanceReviews.status, ["not_started", "self_submitted", "manager_submitted", "calibrated"])));
      if (open.length) throw conflict(`${open.length} review(s) are not finalized yet.`);
    }
    const [row] = await tx.update(reviewCycles).set({ status: to }).where(eq(reviewCycles.id, cycleId)).returning();
    await audit(tx, ctx, {
      action: "cycle.advance",
      entityType: "review_cycle",
      entityId: cycleId,
      before: { status: cycle.status },
      after: { status: to },
    });
    return row;
  });
}

// ---------- Goals ----------

export const goalInput = z.object({
  cycleId: uuid,
  level: z.enum(["organization", "department", "individual"]),
  parentGoalId: uuid.optional().nullable(),
  departmentId: uuid.optional().nullable(),
  employeeId: uuid.optional().nullable(),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  weight: z.number().min(0).max(100).default(0),
  dueDate: z.string().date().optional().nullable(),
});

/**
 * Goals cascade: department goals align to an organization goal, individual
 * goals align to a department or organization goal. Alignment is required for
 * department goals and recommended (optional) for individual goals.
 */
export async function createGoal(db: DB, ctx: Ctx, raw: unknown) {
  const input = goalInput.parse(raw);
  const cycle = await getCycle(db, ctx, input.cycleId);
  if (cycle.status === "closed") throw new DomainError("cycle_closed", "Goals cannot be added to a closed cycle.");

  let parent: typeof goals.$inferSelect | undefined;
  if (input.parentGoalId) {
    parent = first(
      await db
        .select()
        .from(goals)
        .where(and(eq(goals.id, input.parentGoalId), eq(goals.orgId, ctx.orgId), eq(goals.cycleId, input.cycleId))),
      "Parent goal"
    );
  }

  if (input.level === "organization") {
    requirePermission(ctx, "goal.manage_org");
    if (parent) throw new DomainError("invalid_alignment", "Organization goals sit at the top of the cascade.");
    input.departmentId = null;
    input.employeeId = null;
  } else if (input.level === "department") {
    requirePermission(ctx, "goal.manage_department");
    if (!input.departmentId) throw new DomainError("department_required", "Department goals need a department.");
    if (!parent || parent.level !== "organization") {
      throw new DomainError("invalid_alignment", "Department goals must align to an organization goal.");
    }
    if (ctx.role === "manager") {
      const me = ctx.employeeId ? await getOrgEmployee(db, ctx, ctx.employeeId) : null;
      if (me?.departmentId !== input.departmentId) throw forbidden("Managers can only set goals for their own department.");
    }
    await assertRefs(db, ctx, { department: input.departmentId });
    input.employeeId = null;
  } else {
    requirePermission(ctx, "goal.manage_individual");
    if (!input.employeeId) throw new DomainError("employee_required", "Individual goals need an employee.");
    await assertEmployeeAccess(db, ctx, input.employeeId);
    if (parent && parent.level === "individual") {
      throw new DomainError("invalid_alignment", "Individual goals align to a department or organization goal.");
    }
    if (cycle.status !== "draft" && cycle.status !== "goal_setting" && !isOrgWide(ctx)) {
      throw new DomainError("goal_setting_closed", "Individual goals are set during the goal-setting stage.");
    }
    const emp = await getOrgEmployee(db, ctx, input.employeeId);
    input.departmentId = emp.departmentId;
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(goals)
      .values({ ...input, orgId: ctx.orgId, ownerEmployeeId: input.employeeId ?? ctx.employeeId })
      .returning();
    await audit(tx, ctx, { action: "goal.create", entityType: "goal", entityId: row.id, after: row });
    return row;
  });
}

export const goalUpdateInput = z.object({
  status: z.enum(["draft", "active", "achieved", "partially_achieved", "not_achieved", "cancelled"]).optional(),
  weight: z.number().min(0).max(100).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
});

export async function updateGoal(db: DB, ctx: Ctx, goalId: string, raw: unknown) {
  const input = goalUpdateInput.parse(raw);
  const goal = first(await db.select().from(goals).where(and(eq(goals.id, goalId), eq(goals.orgId, ctx.orgId))), "Goal");
  if (goal.level === "organization") requirePermission(ctx, "goal.manage_org");
  else if (goal.level === "department") requirePermission(ctx, "goal.manage_department");
  else await assertEmployeeAccess(db, ctx, goal.employeeId!);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(goals).set({ ...input, updatedAt: new Date() }).where(eq(goals.id, goalId)).returning();
    await audit(tx, ctx, { action: "goal.update", entityType: "goal", entityId: goalId, before: goal, after: row });
    return row;
  });
}

/** Goal cascade for a cycle, filtered to what the caller may see, with KPI achievement. */
export async function goalTree(db: Executor, ctx: Ctx, cycleId: string) {
  requirePermission(ctx, "org.view");
  await getCycle(db, ctx, cycleId);
  const visible = await visibleEmployeeIds(db, ctx);
  const all = await db.select().from(goals).where(and(eq(goals.orgId, ctx.orgId), eq(goals.cycleId, cycleId))).orderBy(asc(goals.createdAt));
  const shown = all.filter((g) => g.level !== "individual" || visible === "all" || visible.includes(g.employeeId!));
  const kpiRows = shown.length
    ? await db.select().from(kpis).where(and(eq(kpis.orgId, ctx.orgId), inArray(kpis.goalId, shown.map((g) => g.id))))
    : [];
  const kpiSummaries = await summarizeKpis(db, ctx.orgId, kpiRows);
  return shown.map((g) => ({ ...g, kpis: kpiSummaries.filter((k) => k.goalId === g.id) }));
}

export async function goalWeightCheck(db: Executor, ctx: Ctx, cycleId: string, employeeId: string) {
  await assertEmployeeAccess(db, ctx, employeeId);
  const rows = await db
    .select({ weight: goals.weight, status: goals.status })
    .from(goals)
    .where(and(eq(goals.orgId, ctx.orgId), eq(goals.cycleId, cycleId), eq(goals.employeeId, employeeId), eq(goals.level, "individual")));
  return validateGoalWeights(rows.filter((r) => r.status !== "cancelled").map((r) => r.weight));
}

// ---------- KPIs ----------

export const kpiInput = z.object({
  goalId: uuid,
  name: z.string().trim().min(2).max(160),
  unit: z.string().trim().min(1).max(30),
  direction: z.enum(["higher_is_better", "lower_is_better"]).default("higher_is_better"),
  baseline: z.number().finite().optional().nullable(),
  target: z.number().finite(),
  ownerEmployeeId: uuid.optional().nullable(),
  frequency: z.enum(["monthly", "quarterly", "semiannual", "annual"]).default("quarterly"),
});

export async function createKpi(db: DB, ctx: Ctx, raw: unknown) {
  const input = kpiInput.parse(raw);
  const goal = first(await db.select().from(goals).where(and(eq(goals.id, input.goalId), eq(goals.orgId, ctx.orgId))), "Goal");
  if (goal.level === "organization") requirePermission(ctx, "goal.manage_org");
  else if (goal.level === "department") requirePermission(ctx, "goal.manage_department");
  else await assertEmployeeAccess(db, ctx, goal.employeeId!);
  await assertRefs(db, ctx, { employee: input.ownerEmployeeId });
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(kpis)
      .values({ ...input, orgId: ctx.orgId, ownerEmployeeId: input.ownerEmployeeId ?? goal.employeeId ?? ctx.employeeId })
      .returning();
    await audit(tx, ctx, { action: "kpi.create", entityType: "kpi", entityId: row.id, after: row });
    return row;
  });
}

export const measurementInput = z
  .object({
    periodStart: z.string().date(),
    periodEnd: z.string().date(),
    actual: z.number().finite(),
    note: z.string().trim().max(1000).optional().nullable(),
  })
  .refine((v) => v.periodEnd >= v.periodStart, { message: "Period end must not precede start.", path: ["periodEnd"] });

/** KPI actuals are recorded by the KPI owner, their managers, or HR. */
export async function recordMeasurement(db: DB, ctx: Ctx, kpiId: string, raw: unknown) {
  requirePermission(ctx, "kpi.record");
  const input = measurementInput.parse(raw);
  const kpi = first(await db.select().from(kpis).where(and(eq(kpis.id, kpiId), eq(kpis.orgId, ctx.orgId))), "KPI");
  if (kpi.ownerEmployeeId) await assertEmployeeAccess(db, ctx, kpi.ownerEmployeeId);
  else if (!isOrgWide(ctx)) throw forbidden();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(kpiMeasurements)
      .values({ ...input, kpiId, orgId: ctx.orgId, recordedBy: ctx.userId })
      .returning();
    await audit(tx, ctx, { action: "kpi.measure", entityType: "kpi", entityId: kpiId, after: row });
    return row;
  });
}

async function summarizeKpis(db: Executor, orgId: string, kpiRows: (typeof kpis.$inferSelect)[]) {
  if (kpiRows.length === 0) return [];
  const ms = await db
    .select()
    .from(kpiMeasurements)
    .where(and(eq(kpiMeasurements.orgId, orgId), inArray(kpiMeasurements.kpiId, kpiRows.map((k) => k.id))))
    .orderBy(asc(kpiMeasurements.periodStart));
  return kpiRows.map((k) => {
    const series = ms.filter((m) => m.kpiId === k.id);
    const latest = series.at(-1) ?? null;
    return {
      ...k,
      measurements: series,
      latestActual: latest?.actual ?? null,
      achievement: latest
        ? Math.round(kpiAchievement({ actual: latest.actual, target: k.target, baseline: k.baseline, direction: k.direction }))
        : null,
    };
  });
}

// ---------- Reviews ----------

export async function listReviews(db: Executor, ctx: Ctx, cycleId: string) {
  await getCycle(db, ctx, cycleId);
  const visible = await visibleEmployeeIds(db, ctx);
  if (visible !== "all" && visible.length === 0) return [];
  const conds = [eq(performanceReviews.orgId, ctx.orgId), eq(performanceReviews.cycleId, cycleId)];
  if (visible !== "all") conds.push(inArray(performanceReviews.employeeId, visible));
  const rows = await db
    .select({
      id: performanceReviews.id,
      employeeId: performanceReviews.employeeId,
      fullName: employees.fullName,
      fullNameAr: employees.fullNameAr,
      reviewerEmployeeId: performanceReviews.reviewerEmployeeId,
      status: performanceReviews.status,
      calculatedRating: performanceReviews.calculatedRating,
      finalRating: performanceReviews.finalRating,
    })
    .from(performanceReviews)
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .where(and(...conds))
    .orderBy(asc(employees.fullName));
  // Employees see their own final rating only once it is finalized.
  return rows.map((r) =>
    r.employeeId === ctx.employeeId && ctx.role === "employee" && r.status !== "finalized"
      ? { ...r, calculatedRating: null, finalRating: null }
      : r
  );
}

/** Full review with goals and required competencies, and both raters' scores. */
export async function getReview(db: Executor, ctx: Ctx, reviewId: string) {
  const review = first(
    await db
      .select()
      .from(performanceReviews)
      .where(and(eq(performanceReviews.id, reviewId), eq(performanceReviews.orgId, ctx.orgId))),
    "Review"
  );
  await assertEmployeeAccess(db, ctx, review.employeeId);
  const cycle = await getCycle(db, ctx, review.cycleId);
  const employee = await getOrgEmployee(db, ctx, review.employeeId);
  const empGoals = await db
    .select()
    .from(goals)
    .where(and(eq(goals.cycleId, review.cycleId), eq(goals.employeeId, review.employeeId), eq(goals.level, "individual")))
    .orderBy(asc(goals.createdAt));
  const comps = employee.positionId
    ? await db
        .select({ id: competencies.id, name: competencies.name, nameAr: competencies.nameAr, category: competencies.category, requiredLevel: positionCompetencies.requiredLevel })
        .from(positionCompetencies)
        .innerJoin(competencies, eq(competencies.id, positionCompetencies.competencyId))
        .where(eq(positionCompetencies.positionId, employee.positionId))
    : [];
  let ratings = await db.select().from(reviewRatings).where(eq(reviewRatings.reviewId, reviewId));
  const calibrations = await db
    .select()
    .from(calibrationAdjustments)
    .where(eq(calibrationAdjustments.reviewId, reviewId))
    .orderBy(asc(calibrationAdjustments.createdAt));

  const isSubject = review.employeeId === ctx.employeeId;
  const hideManagerSide = isSubject && ctx.role !== "admin" && review.status !== "finalized";
  if (hideManagerSide) ratings = ratings.filter((r) => r.rater === "self");
  const isReviewer = review.reviewerEmployeeId != null && review.reviewerEmployeeId === ctx.employeeId;

  const scale = await scaleForCycle(db, cycle);
  return {
    review: hideManagerSide ? { ...review, managerComment: null, calculatedRating: null, finalRating: null } : review,
    cycle,
    scale,
    employee: { id: employee.id, fullName: employee.fullName, fullNameAr: employee.fullNameAr },
    goals: empGoals,
    competencies: comps,
    ratings,
    calibrations: isSubject && review.status !== "finalized" ? [] : calibrations,
    weightCheck: validateGoalWeights(empGoals.filter((g) => g.status !== "cancelled").map((g) => g.weight)),
    permissions: {
      canSelfAssess: isSubject && review.status === "not_started" && cycle.status === "in_review",
      canManagerAssess:
        !isSubject &&
        review.status === "self_submitted" &&
        cycle.status === "in_review" &&
        (isReviewer || isOrgWide(ctx)) &&
        can(ctx, "review.manager"),
      canCalibrate: can(ctx, "review.calibrate") && !isSubject && cycle.status === "calibration" && ["manager_submitted", "calibrated"].includes(review.status),
      canFinalize: can(ctx, "review.calibrate") && !isSubject && ["manager_submitted", "calibrated"].includes(review.status) && ["calibration", "closed"].includes(cycle.status),
    },
  };
}

export const ratingsInput = z.object({
  comment: z.string().trim().max(4000).optional().nullable(),
  goalRatings: z.array(z.object({ goalId: uuid, rating: z.number(), comment: z.string().trim().max(2000).optional().nullable() })).max(30),
  competencyRatings: z.array(z.object({ competencyId: uuid, rating: z.number(), comment: z.string().trim().max(2000).optional().nullable() })).max(40),
});

async function validateRatingSubjects(
  db: Executor,
  review: typeof performanceReviews.$inferSelect,
  input: z.infer<typeof ratingsInput>
) {
  const goalIds = new Set(
    (
      await db
        .select({ id: goals.id })
        .from(goals)
        .where(and(eq(goals.cycleId, review.cycleId), eq(goals.employeeId, review.employeeId), eq(goals.level, "individual")))
    ).map((g) => g.id)
  );
  for (const g of input.goalRatings) {
    if (!goalIds.has(g.goalId)) throw new DomainError("invalid_goal", "A rated goal does not belong to this review.");
  }
  const compIds = new Set(
    (await db.select({ id: competencies.id }).from(competencies).where(eq(competencies.orgId, review.orgId))).map((c) => c.id)
  );
  for (const c of input.competencyRatings) {
    if (!compIds.has(c.competencyId)) throw new DomainError("invalid_competency", "A rated competency is unknown.");
  }
}

export async function submitSelfAssessment(db: DB, ctx: Ctx, reviewId: string, raw: unknown) {
  requirePermission(ctx, "review.self");
  const input = ratingsInput.parse(raw);
  const review = first(
    await db.select().from(performanceReviews).where(and(eq(performanceReviews.id, reviewId), eq(performanceReviews.orgId, ctx.orgId))),
    "Review"
  );
  if (review.employeeId !== ctx.employeeId) throw forbidden("Only the employee can submit their self-assessment.");
  const cycle = await getCycle(db, ctx, review.cycleId);
  assertReviewStep(review.status, "self_submit", cycle.status as CycleStatus);
  overallRatingCheck(input, cycle.ratingScaleMax);
  await validateRatingSubjects(db, review, input);

  return db.transaction(async (tx) => {
    await insertRatings(tx, ctx, reviewId, "self", input);
    const [row] = await tx
      .update(performanceReviews)
      .set({ status: "self_submitted", selfComment: input.comment ?? null, selfSubmittedAt: new Date() })
      .where(eq(performanceReviews.id, reviewId))
      .returning();
    await audit(tx, ctx, { action: "review.self_submit", entityType: "performance_review", entityId: reviewId, after: { status: row.status } });
    return row;
  });
}

/**
 * Manager assessment: computes the weighted overall rating and records each
 * competency rating as a dated competency assessment, so LNA, talent and
 * succession all read from the same evidence.
 */
export async function submitManagerAssessment(db: DB, ctx: Ctx, reviewId: string, raw: unknown) {
  requirePermission(ctx, "review.manager");
  const input = ratingsInput.parse(raw);
  const review = first(
    await db.select().from(performanceReviews).where(and(eq(performanceReviews.id, reviewId), eq(performanceReviews.orgId, ctx.orgId))),
    "Review"
  );
  if (review.employeeId === ctx.employeeId) throw forbidden("You cannot complete the manager assessment of your own review.");
  if (review.reviewerEmployeeId !== ctx.employeeId && !isOrgWide(ctx)) {
    throw forbidden("Only the assigned reviewer or HR can submit the manager assessment.");
  }
  const cycle = await getCycle(db, ctx, review.cycleId);
  assertReviewStep(review.status, "manager_submit", cycle.status as CycleStatus);
  await validateRatingSubjects(db, review, input);

  const weights = new Map(
    (await db.select({ id: goals.id, weight: goals.weight }).from(goals).where(eq(goals.employeeId, review.employeeId))).map((g) => [g.id, g.weight])
  );
  const result = overallRating({
    goals: input.goalRatings.map((g) => ({ goalId: g.goalId, weight: weights.get(g.goalId) ?? 0, rating: g.rating })),
    competencies: input.competencyRatings,
    goalsWeight: cycle.goalsWeight,
    scaleMax: cycle.ratingScaleMax,
  });

  return db.transaction(async (tx) => {
    await insertRatings(tx, ctx, reviewId, "manager", input);
    if (input.competencyRatings.length) {
      await tx.insert(competencyAssessments).values(
        input.competencyRatings.map((c) => ({
          orgId: ctx.orgId,
          employeeId: review.employeeId,
          competencyId: c.competencyId,
          // Competency proficiency is on 1–5; scale the review rating onto it.
          level: Math.max(1, Math.min(5, Math.round((c.rating / cycle.ratingScaleMax) * 5))),
          source: "review",
          reviewId,
          assessedBy: ctx.userId,
          evidence: c.comment?.trim() || `Manager rating in ${cycle.name}`,
        }))
      );
    }
    const [row] = await tx
      .update(performanceReviews)
      .set({
        status: "manager_submitted",
        managerComment: input.comment ?? null,
        managerSubmittedAt: new Date(),
        calculatedRating: result.overall,
      })
      .where(eq(performanceReviews.id, reviewId))
      .returning();
    await audit(tx, ctx, {
      action: "review.manager_submit",
      entityType: "performance_review",
      entityId: reviewId,
      after: { status: row.status, calculatedRating: result.overall, goalScore: result.goalScore, competencyScore: result.competencyScore },
    });
    return { review: row, ...result };
  });
}

function overallRatingCheck(input: z.infer<typeof ratingsInput>, scaleMax: number) {
  for (const r of [...input.goalRatings, ...input.competencyRatings]) {
    if (r.rating < 1 || r.rating > scaleMax) throw new DomainError("rating_out_of_range", `Ratings must be between 1 and ${scaleMax}.`);
  }
}

async function insertRatings(tx: Executor, ctx: Ctx, reviewId: string, rater: "self" | "manager", input: z.infer<typeof ratingsInput>) {
  const rows = [
    ...input.goalRatings.map((g) => ({ subject: "goal" as const, goalId: g.goalId, competencyId: null, rating: g.rating, comment: g.comment ?? null })),
    ...input.competencyRatings.map((c) => ({ subject: "competency" as const, goalId: null, competencyId: c.competencyId, rating: c.rating, comment: c.comment ?? null })),
  ];
  if (rows.length) await tx.insert(reviewRatings).values(rows.map((r) => ({ ...r, orgId: ctx.orgId, reviewId, rater })));
}

export const calibrationInput = z.object({
  sessionName: z.string().trim().min(3).max(120),
  toRating: z.number(),
  reason: z.string().trim().max(2000),
});

/** Calibration never overwrites history: every change is an adjustment row plus an audit entry. */
export async function calibrateReview(db: DB, ctx: Ctx, reviewId: string, raw: unknown) {
  requirePermission(ctx, "review.calibrate");
  const input = calibrationInput.parse(raw);
  const review = first(
    await db.select().from(performanceReviews).where(and(eq(performanceReviews.id, reviewId), eq(performanceReviews.orgId, ctx.orgId))),
    "Review"
  );
  if (review.employeeId === ctx.employeeId) throw forbidden("You cannot calibrate your own rating.");
  const cycle = await getCycle(db, ctx, review.cycleId);
  assertReviewStep(review.status, "calibrate", cycle.status as CycleStatus);
  validateCalibration({ toRating: input.toRating, reason: input.reason, scaleMax: cycle.ratingScaleMax });
  const fromRating = review.finalRating ?? review.calculatedRating;

  return db.transaction(async (tx) => {
    const [adj] = await tx
      .insert(calibrationAdjustments)
      .values({ orgId: ctx.orgId, reviewId, sessionName: input.sessionName, fromRating, toRating: input.toRating, reason: input.reason, adjustedBy: ctx.userId })
      .returning();
    const [row] = await tx
      .update(performanceReviews)
      .set({ status: "calibrated", finalRating: input.toRating })
      .where(eq(performanceReviews.id, reviewId))
      .returning();
    await audit(tx, ctx, {
      action: "review.calibrate",
      entityType: "performance_review",
      entityId: reviewId,
      before: { rating: fromRating },
      after: { rating: input.toRating },
      reason: input.reason,
    });
    return { review: row, adjustment: adj };
  });
}

export async function finalizeReview(db: DB, ctx: Ctx, reviewId: string) {
  requirePermission(ctx, "review.calibrate");
  const review = first(
    await db.select().from(performanceReviews).where(and(eq(performanceReviews.id, reviewId), eq(performanceReviews.orgId, ctx.orgId))),
    "Review"
  );
  if (review.employeeId === ctx.employeeId) throw forbidden("You cannot finalize your own review.");
  const cycle = await getCycle(db, ctx, review.cycleId);
  assertReviewStep(review.status, "finalize", cycle.status as CycleStatus);
  const finalRating = review.finalRating ?? review.calculatedRating;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(performanceReviews)
      .set({ status: "finalized", finalRating, finalizedAt: new Date() })
      .where(eq(performanceReviews.id, reviewId))
      .returning();
    await audit(tx, ctx, { action: "review.finalize", entityType: "performance_review", entityId: reviewId, after: { finalRating } });
    return row;
  });
}

/** Latest finalized review per employee: the performance input for LNA, talent and IDP. */
export async function latestFinalizedReview(db: Executor, orgId: string, employeeId: string) {
  const [row] = await db
    .select({
      id: performanceReviews.id,
      finalRating: performanceReviews.finalRating,
      cycleId: reviewCycles.id,
      cycleName: reviewCycles.name,
      scaleMax: reviewCycles.ratingScaleMax,
      finalizedAt: performanceReviews.finalizedAt,
    })
    .from(performanceReviews)
    .innerJoin(reviewCycles, eq(reviewCycles.id, performanceReviews.cycleId))
    .where(
      and(
        eq(performanceReviews.orgId, orgId),
        eq(performanceReviews.employeeId, employeeId),
        eq(performanceReviews.status, "finalized"),
        isNotNull(performanceReviews.finalRating)
      )
    )
    .orderBy(desc(reviewCycles.periodEnd))
    .limit(1);
  return row ?? null;
}

// ---------- Continuous feedback ----------

export const feedbackInput = z.object({
  toEmployeeId: uuid,
  type: z.enum(["recognition", "constructive", "request"]),
  visibility: z.enum(["shared", "manager_only"]).default("shared"),
  competencyId: uuid.optional().nullable(),
  body: z.string().trim().min(5).max(2000),
});

export async function giveFeedback(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "feedback.give");
  const input = feedbackInput.parse(raw);
  if (!ctx.employeeId) throw forbidden("Your account is not linked to an employee record.");
  if (input.toEmployeeId === ctx.employeeId) throw new DomainError("self_feedback", "You cannot give feedback to yourself.");
  await getOrgEmployee(db, ctx, input.toEmployeeId);
  await assertRefs(db, ctx, { competency: input.competencyId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(feedback).values({ ...input, orgId: ctx.orgId, fromEmployeeId: ctx.employeeId }).returning();
    await audit(tx, ctx, { action: "feedback.give", entityType: "employee", entityId: input.toEmployeeId, after: { id: row.id, type: row.type } });
    return row;
  });
}

/**
 * Feedback visible to the caller about one employee: the recipient sees
 * shared feedback; managers in the line and HR see everything; authors always
 * see what they wrote.
 */
export async function listFeedback(db: Executor, ctx: Ctx, employeeId: string) {
  const isSubject = employeeId === ctx.employeeId;
  let canSeeAll = false;
  if (!isSubject) {
    try {
      await assertEmployeeAccess(db, ctx, employeeId);
      canSeeAll = ctx.role !== "employee";
    } catch {
      canSeeAll = false;
    }
  }
  const conds = [eq(feedback.orgId, ctx.orgId), eq(feedback.toEmployeeId, employeeId)];
  const rows = await db
    .select({
      id: feedback.id,
      type: feedback.type,
      visibility: feedback.visibility,
      body: feedback.body,
      createdAt: feedback.createdAt,
      fromEmployeeId: feedback.fromEmployeeId,
      fromName: employees.fullName,
      fromNameAr: employees.fullNameAr,
      competencyId: feedback.competencyId,
    })
    .from(feedback)
    .leftJoin(employees, eq(employees.id, feedback.fromEmployeeId))
    .where(
      canSeeAll
        ? and(...conds)
        : isSubject
          ? and(...conds, eq(feedback.visibility, "shared"))
          : and(...conds, eq(feedback.fromEmployeeId, ctx.employeeId ?? "00000000-0000-0000-0000-000000000000"))
    )
    .orderBy(desc(feedback.createdAt));
  return rows;
}

// ---------- Performance improvement plans ----------

export const pipInput = z
  .object({
    employeeId: uuid,
    reviewId: uuid.optional().nullable(),
    reason: z.string().trim().min(20).max(4000),
    startDate: z.string().date(),
    endDate: z.string().date(),
    objectives: z
      .array(
        z.object({
          objective: z.string().trim().min(5).max(500),
          successCriteria: z.string().trim().min(10).max(1000),
          supportProvided: z.string().trim().max(1000).optional().nullable(),
          dueDate: z.string().date(),
        })
      )
      .min(1)
      .max(10),
  })
  .refine((v) => v.endDate > v.startDate, { message: "The plan must end after it starts.", path: ["endDate"] });

export async function createImprovementPlan(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "pip.manage");
  const input = pipInput.parse(raw);
  await assertEmployeeAccess(db, ctx, input.employeeId, { allowSelf: false });
  const open = await db
    .select({ id: improvementPlans.id })
    .from(improvementPlans)
    .where(and(eq(improvementPlans.employeeId, input.employeeId), inArray(improvementPlans.status, ["draft", "active"])));
  if (open.length) throw conflict("This employee already has an open improvement plan.");
  if (input.reviewId) {
    // The linked review must be this employee's, in this organization.
    const [review] = await db
      .select({ id: performanceReviews.id })
      .from(performanceReviews)
      .where(and(eq(performanceReviews.id, input.reviewId), eq(performanceReviews.orgId, ctx.orgId), eq(performanceReviews.employeeId, input.employeeId)));
    if (!review) throw invalidReference();
  }
  return db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(improvementPlans)
      .values({
        orgId: ctx.orgId,
        employeeId: input.employeeId,
        reviewId: input.reviewId ?? null,
        managerEmployeeId: ctx.employeeId,
        reason: input.reason,
        startDate: input.startDate,
        endDate: input.endDate,
        status: "active",
      })
      .returning();
    await tx.insert(improvementObjectives).values(input.objectives.map((o) => ({ ...o, orgId: ctx.orgId, planId: plan.id })));
    await audit(tx, ctx, { action: "pip.create", entityType: "improvement_plan", entityId: plan.id, after: plan, reason: input.reason });
    return plan;
  });
}

export async function listImprovementPlans(db: Executor, ctx: Ctx, employeeId?: string) {
  const visible = await visibleEmployeeIds(db, ctx);
  const conds = [eq(improvementPlans.orgId, ctx.orgId)];
  if (employeeId) {
    await assertEmployeeAccess(db, ctx, employeeId);
    conds.push(eq(improvementPlans.employeeId, employeeId));
  } else if (visible !== "all") {
    if (visible.length === 0) return [];
    conds.push(inArray(improvementPlans.employeeId, visible));
  }
  const plans = await db
    .select({ plan: improvementPlans, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(improvementPlans)
    .innerJoin(employees, eq(employees.id, improvementPlans.employeeId))
    .where(and(...conds))
    .orderBy(desc(improvementPlans.createdAt));
  const objs = plans.length
    ? await db.select().from(improvementObjectives).where(inArray(improvementObjectives.planId, plans.map((p) => p.plan.id)))
    : [];
  return plans.map((p) => ({ ...p.plan, fullName: p.fullName, fullNameAr: p.fullNameAr, objectives: objs.filter((o) => o.planId === p.plan.id) }));
}

export const pipCloseInput = z.object({
  status: z.enum(["completed_successful", "completed_unsuccessful", "cancelled"]),
  outcomeNote: z.string().trim().min(10).max(4000),
});

export async function closeImprovementPlan(db: DB, ctx: Ctx, planId: string, raw: unknown) {
  requirePermission(ctx, "pip.manage");
  const input = pipCloseInput.parse(raw);
  const plan = first(await db.select().from(improvementPlans).where(and(eq(improvementPlans.id, planId), eq(improvementPlans.orgId, ctx.orgId))), "Improvement plan");
  await assertEmployeeAccess(db, ctx, plan.employeeId, { allowSelf: false });
  if (!["draft", "active"].includes(plan.status)) throw conflict("This plan is already closed.");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(improvementPlans).set(input).where(eq(improvementPlans.id, planId)).returning();
    await audit(tx, ctx, { action: "pip.close", entityType: "improvement_plan", entityId: planId, before: { status: plan.status }, after: { status: input.status }, reason: input.outcomeNote });
    return row;
  });
}

// ---------- Analytics ----------

export async function cycleAnalytics(db: Executor, ctx: Ctx, cycleId: string) {
  requirePermission(ctx, "review.view_team");
  const cycle = await getCycle(db, ctx, cycleId);
  const reviews = await listReviews(db, ctx, cycleId);
  const byStatus: Record<string, number> = {};
  for (const r of reviews) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const rated = reviews.map((r) => r.finalRating ?? r.calculatedRating).filter((x): x is number => x != null);
  const calibrated = await db
    .select({ id: calibrationAdjustments.id, from: calibrationAdjustments.fromRating, to: calibrationAdjustments.toRating })
    .from(calibrationAdjustments)
    .innerJoin(performanceReviews, eq(performanceReviews.id, calibrationAdjustments.reviewId))
    .where(and(eq(performanceReviews.cycleId, cycleId), eq(calibrationAdjustments.orgId, ctx.orgId)));
  return {
    cycle,
    total: reviews.length,
    byStatus,
    completion: reviews.length ? Math.round(((byStatus.finalized ?? 0) / reviews.length) * 100) : 0,
    distribution: ratingDistribution(rated, cycle.ratingScaleMax),
    mean: rated.length ? Math.round((rated.reduce((s, r) => s + r, 0) / rated.length) * 100) / 100 : null,
    calibrationChanges: calibrated.length,
    calibrationMovedUp: calibrated.filter((c) => c.from != null && c.to > c.from).length,
    calibrationMovedDown: calibrated.filter((c) => c.from != null && c.to < c.from).length,
  };
}


/** Calibration changes across cycles, scoped to the caller's visible employees. */
export async function calibrationLog(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "review.view_team");
  const visible = await visibleEmployeeIds(db, ctx);
  const rows = await db
    .select({
      a: calibrationAdjustments,
      employeeId: performanceReviews.employeeId,
      fullName: employees.fullName,
      fullNameAr: employees.fullNameAr,
      cycleName: reviewCycles.name,
    })
    .from(calibrationAdjustments)
    .innerJoin(performanceReviews, eq(performanceReviews.id, calibrationAdjustments.reviewId))
    .innerJoin(employees, eq(employees.id, performanceReviews.employeeId))
    .innerJoin(reviewCycles, eq(reviewCycles.id, performanceReviews.cycleId))
    .where(eq(calibrationAdjustments.orgId, ctx.orgId))
    .orderBy(desc(calibrationAdjustments.createdAt));
  return rows
    .filter((r) => visible === "all" || (visible.includes(r.employeeId) && r.employeeId !== ctx.employeeId))
    .map((r) => ({ ...r.a, employeeId: r.employeeId, fullName: r.fullName, fullNameAr: r.fullNameAr, cycleName: r.cycleName }));
}
