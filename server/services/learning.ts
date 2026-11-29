// Priority 3: learning and development management.
//
// Links: enrollments carry their source (LNA gap, IDP action, succession
// nomination, performance review, manager, self). Completing an enrollment
// linked to an IDP action completes that action with evidence. Level-3
// evaluations record a competency assessment, so effectiveness is measured in
// the same competency data that drives gaps, talent and succession.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  activityCompletions,
  competencies,
  competencyAssessments,
  departments,
  developmentActions,
  employees,
  enrollments,
  idps,
  learningActivities,
  learningPathItems,
  learningPaths,
  learningPrograms,
  lnaGaps,
  lnaRootCauses,
  trainingEvaluations,
} from "@/db/schema";
import { completionState, effectiveness, trainingSuitability } from "@/domain/learning";
import type { RootCause } from "@/domain/lna";
import { DomainError } from "@/domain/performance";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertEmployeeAccess, can, isOrgWide, requirePermission, visibleEmployeeIds } from "../rbac";
import { employeeNominations } from "./succession";
import { assertRefs, assertSourceRef, first, getOrgEmployee, latestCompetencyLevels, positionFit } from "./shared";

const uuid = z.string().uuid();
const ACTIVE: ("enrolled" | "in_progress")[] = ["enrolled", "in_progress"];

// ---------- Catalogue ----------

export const programInput = z.object({
  title: z.string().trim().min(3).max(200),
  titleAr: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  programType: z.enum(["course", "workshop", "elearning", "certification", "development_program"]),
  provider: z.string().trim().max(120).optional().nullable(),
  modality: z.enum(["classroom", "online", "blended", "on_the_job"]).default("blended"),
  durationHours: z.number().min(0).max(2000).optional().nullable(),
  competencyId: uuid.optional().nullable(),
  targetLevel: z.number().int().min(1).max(5).optional().nullable(),
  capacity: z.number().int().min(1).max(10000).optional().nullable(),
});

export async function listPrograms(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "learning.view");
  const rows = await db
    .select({ p: learningPrograms, competencyName: competencies.name, competencyNameAr: competencies.nameAr })
    .from(learningPrograms)
    .leftJoin(competencies, eq(competencies.id, learningPrograms.competencyId))
    .where(eq(learningPrograms.orgId, ctx.orgId))
    .orderBy(asc(learningPrograms.title));
  const acts = await db.select().from(learningActivities).where(eq(learningActivities.orgId, ctx.orgId)).orderBy(asc(learningActivities.sequence));
  const enr = await db.select({ programId: enrollments.programId, status: enrollments.status }).from(enrollments).where(eq(enrollments.orgId, ctx.orgId));
  return rows.map((r) => ({
    ...r.p,
    competencyName: r.competencyName,
    competencyNameAr: r.competencyNameAr,
    activities: acts.filter((a) => a.programId === r.p.id),
    activeEnrollments: enr.filter((e) => e.programId === r.p.id && ACTIVE.includes(e.status as never)).length,
    completions: enr.filter((e) => e.programId === r.p.id && e.status === "completed").length,
  }));
}

export async function createProgram(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "learning.manage");
  const input = programInput.parse(raw);
  await assertRefs(db, ctx, { competency: input.competencyId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(learningPrograms).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "learning.program.create", entityType: "learning_program", entityId: row.id, after: row });
    return row;
  });
}

export async function updateProgram(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "learning.manage");
  const input = programInput.partial().extend({ isActive: z.boolean().optional() }).parse(raw);
  const before = await loadProgram(db, ctx, id);
  await assertRefs(db, ctx, { competency: input.competencyId });
  return db.transaction(async (tx) => {
    const [row] = await tx.update(learningPrograms).set(input).where(and(eq(learningPrograms.id, id), eq(learningPrograms.orgId, ctx.orgId))).returning();
    await audit(tx, ctx, { action: "learning.program.update", entityType: "learning_program", entityId: id, before, after: row });
    return row;
  });
}

async function loadProgram(db: Executor, ctx: Ctx, id: string) {
  return first(await db.select().from(learningPrograms).where(and(eq(learningPrograms.id, id), eq(learningPrograms.orgId, ctx.orgId))), "Learning program");
}

export const activityInput = z.object({
  title: z.string().trim().min(2).max(200),
  titleAr: z.string().trim().max(200).optional().nullable(),
  activityType: z.enum(["session", "module", "assignment", "assessment", "coaching", "project"]),
  durationHours: z.number().min(0).max(500).optional().nullable(),
  required: z.boolean().default(true),
});

export async function addActivity(db: DB, ctx: Ctx, programId: string, raw: unknown) {
  requirePermission(ctx, "learning.manage");
  const input = activityInput.parse(raw);
  await loadProgram(db, ctx, programId);
  const existing = await db.select({ seq: learningActivities.sequence }).from(learningActivities).where(eq(learningActivities.programId, programId));
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(learningActivities)
      .values({ ...input, orgId: ctx.orgId, programId, sequence: Math.max(0, ...existing.map((e) => e.seq)) + 1 })
      .returning();
    await audit(tx, ctx, { action: "learning.activity.add", entityType: "learning_program", entityId: programId, after: row });
    return row;
  });
}

// ---------- Paths ----------

/** Accepts `programIds`, or `programRows: [{ id }]` as sent by the ordered form. */
const normalizePathBody = (raw: unknown) => {
  const b = (raw ?? {}) as Record<string, unknown>;
  if (!b.programIds && Array.isArray(b.programRows)) return { ...b, programIds: (b.programRows as { id: string }[]).map((r) => r.id) };
  return b;
};

export const pathInput = z.object({
  title: z.string().trim().min(3).max(200),
  titleAr: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  competencyId: uuid.optional().nullable(),
  targetPositionId: uuid.optional().nullable(),
  programIds: z.array(uuid).min(1).max(20),
});

export async function listPaths(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "learning.view");
  const paths = await db.select().from(learningPaths).where(eq(learningPaths.orgId, ctx.orgId)).orderBy(asc(learningPaths.title));
  const items = await db.select().from(learningPathItems).where(eq(learningPathItems.orgId, ctx.orgId)).orderBy(asc(learningPathItems.sequence));
  return paths.map((p) => ({ ...p, items: items.filter((i) => i.pathId === p.id) }));
}

export async function createPath(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "learning.manage");
  const { programIds, ...input } = pathInput.parse(normalizePathBody(raw));
  const progs = await db.select({ id: learningPrograms.id }).from(learningPrograms).where(and(eq(learningPrograms.orgId, ctx.orgId), inArray(learningPrograms.id, programIds)));
  if (progs.length !== new Set(programIds).size) throw new DomainError("invalid_program", "Every program in a path must exist in this organization.");
  await assertRefs(db, ctx, { competency: input.competencyId, position: input.targetPositionId });
  return db.transaction(async (tx) => {
    const [path] = await tx.insert(learningPaths).values({ ...input, orgId: ctx.orgId }).returning();
    await tx.insert(learningPathItems).values([...new Set(programIds)].map((programId, i) => ({ pathId: path.id, programId, orgId: ctx.orgId, sequence: i + 1 })));
    await audit(tx, ctx, { action: "learning.path.create", entityType: "learning_path", entityId: path.id, after: { ...path, programIds } });
    return path;
  });
}

// ---------- Enrollment ----------

export const enrollInput = z.object({
  employeeId: uuid,
  programId: uuid,
  source: z.enum(["lna", "idp", "succession", "performance", "manager", "self"]),
  sourceRef: uuid.optional().nullable(),
  devActionId: uuid.optional().nullable(),
  pathId: uuid.optional().nullable(),
  dueDate: z.string().date().optional().nullable(),
});

/**
 * Enroll an employee. Employees may enroll themselves; managers enroll their
 * reporting line; HR anyone. Duplicate active enrollments and over-capacity
 * programs are refused. An IDP action link must belong to the same employee.
 */
export async function enroll(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "learning.enroll");
  const input = enrollInput.parse(raw);
  await assertEmployeeAccess(db, ctx, input.employeeId);
  if (input.employeeId === ctx.employeeId && !["self", "idp"].includes(input.source) && !isOrgWide(ctx)) {
    throw forbidden("Self-enrollment is recorded as self or IDP sourced.");
  }
  const program = await loadProgram(db, ctx, input.programId);
  if (!program.isActive) throw conflict("This program is not open for enrollment.");
  await assertRefs(db, ctx, { learningPath: input.pathId });
  await assertSourceRef(db, ctx, "enrollment", input.source, input.sourceRef);
  const active = await db
    .select({ id: enrollments.id, employeeId: enrollments.employeeId })
    .from(enrollments)
    .where(and(eq(enrollments.programId, program.id), inArray(enrollments.status, ACTIVE)));
  if (active.some((a) => a.employeeId === input.employeeId)) throw conflict("The employee is already enrolled in this program.");
  if (program.capacity && active.length >= program.capacity) throw conflict("This program is full.");
  if (input.devActionId) {
    const [act] = await db
      .select({ a: developmentActions, employeeId: idps.employeeId })
      .from(developmentActions)
      .innerJoin(idps, eq(idps.id, developmentActions.idpId))
      .where(and(eq(developmentActions.id, input.devActionId), eq(developmentActions.orgId, ctx.orgId)));
    if (!act || act.employeeId !== input.employeeId) throw new DomainError("invalid_action", "The development action belongs to another employee.");
  }
  const levels = program.competencyId ? await latestCompetencyLevels(db, ctx.orgId, input.employeeId) : null;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(enrollments)
      .values({
        ...input,
        orgId: ctx.orgId,
        enrolledBy: ctx.userId,
        baselineLevel: program.competencyId ? (levels!.get(program.competencyId)?.level ?? null) : null,
      })
      .returning();
    if (input.devActionId) {
      await tx
        .update(developmentActions)
        .set({ learningProgramId: program.id, status: "in_progress" })
        .where(and(eq(developmentActions.id, input.devActionId), inArray(developmentActions.status, ["not_started", "blocked"])));
    }
    await audit(tx, ctx, { action: "learning.enroll", entityType: "enrollment", entityId: row.id, after: row });
    return row;
  });
}

/** Enroll in every program of a path that the employee is not already in. */
export async function enrollPath(db: DB, ctx: Ctx, pathId: string, raw: unknown) {
  const { employeeId, source } = z.object({ employeeId: uuid, source: enrollInput.shape.source }).parse(raw);
  requirePermission(ctx, "learning.enroll");
  await assertEmployeeAccess(db, ctx, employeeId);
  const path = first(await db.select().from(learningPaths).where(and(eq(learningPaths.id, pathId), eq(learningPaths.orgId, ctx.orgId))), "Learning path");
  const items = await db.select().from(learningPathItems).where(eq(learningPathItems.pathId, path.id)).orderBy(asc(learningPathItems.sequence));
  const mine = await db.select({ programId: enrollments.programId }).from(enrollments).where(and(eq(enrollments.employeeId, employeeId), inArray(enrollments.status, [...ACTIVE, "completed"])));
  const created = [];
  for (const it of items) {
    if (mine.some((m) => m.programId === it.programId)) continue;
    created.push(await enroll(db, ctx, { employeeId, programId: it.programId, source, pathId: path.id }));
  }
  return { enrolled: created.length };
}

async function loadEnrollment(db: Executor, ctx: Ctx, id: string) {
  const e = first(await db.select().from(enrollments).where(and(eq(enrollments.id, id), eq(enrollments.orgId, ctx.orgId))), "Enrollment");
  await assertEmployeeAccess(db, ctx, e.employeeId);
  return e;
}

/** Mark an activity done; when every required activity is done the enrollment completes. */
export async function completeActivity(db: DB, ctx: Ctx, enrollmentId: string, raw: unknown) {
  const { activityId, score } = z.object({ activityId: uuid, score: z.number().min(0).max(100).optional().nullable() }).parse(raw);
  const e = await loadEnrollment(db, ctx, enrollmentId);
  if (!ACTIVE.includes(e.status as never)) throw conflict("This enrollment is closed.");
  const acts = await db.select().from(learningActivities).where(eq(learningActivities.programId, e.programId));
  if (!acts.some((a) => a.id === activityId)) throw new DomainError("invalid_activity", "The activity belongs to another program.");
  return db.transaction(async (tx) => {
    await tx.insert(activityCompletions).values({ orgId: ctx.orgId, enrollmentId, activityId, score: score ?? null }).onConflictDoNothing();
    const done = (await tx.select({ id: activityCompletions.activityId }).from(activityCompletions).where(eq(activityCompletions.enrollmentId, enrollmentId))).map((d) => d.id);
    const state = completionState(acts, done);
    await tx.update(enrollments).set({ status: "in_progress", startedAt: e.startedAt ?? new Date() }).where(eq(enrollments.id, enrollmentId));
    await audit(tx, ctx, { action: "learning.activity.complete", entityType: "enrollment", entityId: enrollmentId, after: { activityId, score } });
    if (state.complete) await finishEnrollment(tx, ctx, e, "Completed all required activities.");
    return state;
  });
}

/** Manual completion: for programs without required activities, recorded by the manager or HR. */
export async function completeEnrollment(db: DB, ctx: Ctx, enrollmentId: string, raw: unknown) {
  const { note } = z.object({ note: z.string().trim().min(10).max(1000) }).parse(raw);
  const e = await loadEnrollment(db, ctx, enrollmentId);
  if (e.employeeId === ctx.employeeId && !isOrgWide(ctx)) throw forbidden("Completion is confirmed by the manager or HR.");
  if (!ACTIVE.includes(e.status as never)) throw conflict("This enrollment is closed.");
  const acts = await db.select().from(learningActivities).where(eq(learningActivities.programId, e.programId));
  const done = (await db.select({ id: activityCompletions.activityId }).from(activityCompletions).where(eq(activityCompletions.enrollmentId, enrollmentId))).map((d) => d.id);
  const state = completionState(acts, done);
  if (state.required > 0 && !state.complete) throw new DomainError("incomplete", `${state.required - state.requiredDone} required activities are still open.`);
  return db.transaction(async (tx) => finishEnrollment(tx, ctx, e, note));
}

async function finishEnrollment(tx: Executor, ctx: Ctx, e: typeof enrollments.$inferSelect, note: string) {
  const program = first(await tx.select().from(learningPrograms).where(eq(learningPrograms.id, e.programId)), "Learning program");
  const now = new Date();
  const [row] = await tx.update(enrollments).set({ status: "completed", completedAt: now, completionNote: note }).where(eq(enrollments.id, e.id)).returning();
  if (e.devActionId) {
    await tx
      .update(developmentActions)
      .set({
        status: "completed",
        progress: 100,
        completedAt: now,
        completionEvidence: `Completed "${program.title}" on ${now.toISOString().slice(0, 10)} (TALYX learning record). ${note}`,
      })
      .where(and(eq(developmentActions.id, e.devActionId), inArray(developmentActions.status, ["not_started", "in_progress", "blocked"])));
  }
  await audit(tx, ctx, { action: "learning.complete", entityType: "enrollment", entityId: e.id, after: { status: "completed", devActionId: e.devActionId } });
  return row;
}

export async function withdrawEnrollment(db: DB, ctx: Ctx, enrollmentId: string, raw: unknown) {
  const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(raw);
  const e = await loadEnrollment(db, ctx, enrollmentId);
  if (!ACTIVE.includes(e.status as never)) throw conflict("This enrollment is closed.");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(enrollments).set({ status: "withdrawn", completionNote: reason }).where(eq(enrollments.id, enrollmentId)).returning();
    await audit(tx, ctx, { action: "learning.withdraw", entityType: "enrollment", entityId: enrollmentId, reason });
    return row;
  });
}

// ---------- Evaluation ----------

export const evaluationInput = z.object({
  level: z.number().int().min(1).max(4),
  rating: z.number().int().min(1).max(5).optional().nullable(),
  preScore: z.number().min(0).max(100).optional().nullable(),
  postScore: z.number().min(0).max(100).optional().nullable(),
  comment: z.string().trim().max(2000).optional().nullable(),
  kpiId: uuid.optional().nullable(),
  /** Level 3: the manager's re-assessment of the program competency (1–5). */
  competencyLevel: z.number().int().min(1).max(5).optional().nullable(),
});

/**
 * Level 1 (reaction) by the learner; level 2 (learning) and 4 (results) by HR;
 * level 3 (behaviour) by the learner's manager line or HR, never the learner,
 * and it records a competency assessment for the program's competency.
 */
export async function evaluate(db: DB, ctx: Ctx, enrollmentId: string, raw: unknown) {
  const input = evaluationInput.parse(raw);
  const e = await loadEnrollment(db, ctx, enrollmentId);
  if (e.status !== "completed") throw conflict("Evaluate after completion.");
  await assertRefs(db, ctx, { kpi: input.kpiId });
  const isLearner = e.employeeId === ctx.employeeId;
  if (input.level === 1) {
    if (!isLearner) throw forbidden("Reaction is rated by the learner.");
    if (input.rating == null) throw new DomainError("rating_required", "Give a 1–5 rating.");
  } else if (input.level === 3) {
    if (isLearner || ctx.role === "employee") throw forbidden("Behaviour change is assessed by the manager or HR.");
    if (input.rating == null || !input.comment || input.comment.length < 10) throw new DomainError("evidence_required", "Give a 1–5 rating and the behaviour observed.");
  } else {
    if (!isOrgWide(ctx)) throw forbidden("Learning and results evaluations are recorded by HR.");
    if (input.level === 2 && (input.preScore == null || input.postScore == null)) throw new DomainError("scores_required", "Record pre- and post-assessment scores.");
    if (input.level === 4 && (!input.comment || input.comment.length < 10)) throw new DomainError("evidence_required", "Describe the business result observed.");
  }
  const program = await loadProgram(db, ctx, e.programId);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(trainingEvaluations)
      .values({ orgId: ctx.orgId, enrollmentId, level: input.level, rating: input.rating ?? null, preScore: input.preScore ?? null, postScore: input.postScore ?? null, comment: input.comment ?? null, kpiId: input.kpiId ?? null, evaluatedBy: ctx.userId })
      .returning();
    if (input.level === 3 && input.competencyLevel && program.competencyId) {
      await tx.insert(competencyAssessments).values({
        orgId: ctx.orgId,
        employeeId: e.employeeId,
        competencyId: program.competencyId,
        level: input.competencyLevel,
        source: "manager",
        assessedBy: ctx.userId,
        evidence: `Post-training behaviour review (${program.title}): ${input.comment}`,
      });
    }
    await audit(tx, ctx, { action: `learning.evaluate.l${input.level}`, entityType: "enrollment", entityId: enrollmentId, after: row });
    return row;
  });
}

// ---------- Views ----------

/** Enrollments visible to the caller, optionally for one employee. */
export async function listEnrollments(db: Executor, ctx: Ctx, employeeId?: string) {
  requirePermission(ctx, "learning.view");
  let scope: string[] | "all";
  if (employeeId) {
    await assertEmployeeAccess(db, ctx, employeeId);
    scope = [employeeId];
  } else scope = await visibleEmployeeIds(db, ctx);
  if (scope !== "all" && scope.length === 0) return [];
  const rows = await db
    .select({ e: enrollments, programTitle: learningPrograms.title, programTitleAr: learningPrograms.titleAr, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(enrollments)
    .innerJoin(learningPrograms, eq(learningPrograms.id, enrollments.programId))
    .innerJoin(employees, eq(employees.id, enrollments.employeeId))
    .where(and(eq(enrollments.orgId, ctx.orgId), ...(scope === "all" ? [] : [inArray(enrollments.employeeId, scope)])))
    .orderBy(desc(enrollments.createdAt));
  const ids = rows.map((r) => r.e.id);
  const comps = ids.length ? await db.select().from(activityCompletions).where(inArray(activityCompletions.enrollmentId, ids)) : [];
  const evals = ids.length ? await db.select().from(trainingEvaluations).where(inArray(trainingEvaluations.enrollmentId, ids)) : [];
  const acts = rows.length ? await db.select().from(learningActivities).where(inArray(learningActivities.programId, [...new Set(rows.map((r) => r.e.programId))])).orderBy(asc(learningActivities.sequence)) : [];
  return rows.map((r) => {
    const mineActs = acts.filter((a) => a.programId === r.e.programId);
    const done = comps.filter((c) => c.enrollmentId === r.e.id).map((c) => c.activityId);
    return {
      ...r.e,
      programTitle: r.programTitle,
      programTitleAr: r.programTitleAr,
      fullName: r.fullName,
      fullNameAr: r.fullNameAr,
      activities: mineActs.map((a) => ({ ...a, done: done.includes(a.id) })),
      progress: completionState(mineActs, done),
      evaluations: evals.filter((v) => v.enrollmentId === r.e.id),
    };
  });
}

/** Effectiveness of one program from its enrollments, evaluations and competency re-assessments. */
export async function programEffectiveness(db: Executor, ctx: Ctx, programId: string) {
  requirePermission(ctx, "learning.analytics");
  const program = await loadProgram(db, ctx, programId);
  const visible = await visibleEmployeeIds(db, ctx);
  const rows = (await db.select().from(enrollments).where(eq(enrollments.programId, programId))).filter((r) => visible === "all" || visible.includes(r.employeeId));
  const evals = rows.length ? await db.select().from(trainingEvaluations).where(inArray(trainingEvaluations.enrollmentId, rows.map((r) => r.id))).orderBy(desc(trainingEvaluations.createdAt)) : [];
  const latest = (enrollmentId: string, level: number) => evals.find((v) => v.enrollmentId === enrollmentId && v.level === level);
  const after = async (r: typeof rows[number]) => {
    if (!program.competencyId || !r.completedAt) return null;
    const [a] = await db
      .select({ level: competencyAssessments.level, at: competencyAssessments.assessedAt })
      .from(competencyAssessments)
      .where(and(eq(competencyAssessments.employeeId, r.employeeId), eq(competencyAssessments.competencyId, program.competencyId)))
      .orderBy(desc(competencyAssessments.assessedAt))
      .limit(1);
    return a && a.at >= r.completedAt ? a.level : null;
  };
  const data = await Promise.all(
    rows.map(async (r) => ({
      status: r.status,
      baselineLevel: r.baselineLevel,
      levelAfter: await after(r),
      reaction: latest(r.id, 1)?.rating ?? null,
      preScore: latest(r.id, 2)?.preScore ?? null,
      postScore: latest(r.id, 2)?.postScore ?? null,
      behaviour: latest(r.id, 3)?.rating ?? null,
    }))
  );
  return { program, ...effectiveness(data) };
}

/** Participation and outcomes across the caller's scope. */
export async function learningAnalytics(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "learning.analytics");
  const list = await listEnrollments(db, ctx);
  const programs = await db.select().from(learningPrograms).where(eq(learningPrograms.orgId, ctx.orgId));
  const people = await db
    .select({ id: employees.id, departmentId: employees.departmentId, dept: departments.name, deptAr: departments.nameAr })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(and(eq(employees.orgId, ctx.orgId), eq(employees.status, "active")));
  const visible = await visibleEmployeeIds(db, ctx);
  const scoped = people.filter((p) => visible === "all" || visible.includes(p.id));
  const hours = (programId: string) => programs.find((p) => p.id === programId)?.durationHours ?? 0;
  const byDept = new Map<string, { name: string; nameAr: string | null; headcount: number; participants: Set<string>; completed: number; hours: number }>();
  for (const p of scoped) {
    const k = p.departmentId ?? "none";
    const d = byDept.get(k) ?? { name: p.dept ?? "—", nameAr: p.deptAr, headcount: 0, participants: new Set<string>(), completed: 0, hours: 0 };
    d.headcount++;
    byDept.set(k, d);
  }
  for (const e of list) {
    const p = scoped.find((x) => x.id === e.employeeId);
    if (!p) continue;
    const d = byDept.get(p.departmentId ?? "none")!;
    d.participants.add(e.employeeId);
    if (e.status === "completed") {
      d.completed++;
      d.hours += hours(e.programId);
    }
  }
  const bySource: Record<string, number> = {};
  for (const e of list) bySource[e.source] = (bySource[e.source] ?? 0) + 1;
  const decided = list.filter((e) => !ACTIVE.includes(e.status as never));
  return {
    headcount: scoped.length,
    participants: new Set(list.map((e) => e.employeeId)).size,
    enrollments: list.length,
    active: list.filter((e) => ACTIVE.includes(e.status as never)).length,
    completed: list.filter((e) => e.status === "completed").length,
    completionRate: decided.length ? Math.round((list.filter((e) => e.status === "completed").length / decided.length) * 100) : null,
    hours: list.filter((e) => e.status === "completed").reduce((s, e) => s + hours(e.programId), 0),
    bySource,
    byDepartment: [...byDept.values()].map((d) => ({ name: d.name, nameAr: d.nameAr, headcount: d.headcount, participants: d.participants.size, participationRate: d.headcount ? Math.round((d.participants.size / d.headcount) * 100) : 0, completed: d.completed, hours: d.hours })),
  };
}

// ---------- Recommendations ----------

/**
 * Programs matched to the employee's competency gaps (current position, and
 * target positions where the caller may see succession data). Each comes with
 * its reason. Where a documented LNA root cause says training is not
 * indicated, the program is returned as "not recommended" with that reason.
 */
export async function recommendLearning(db: Executor, ctx: Ctx, employeeId: string) {
  requirePermission(ctx, "learning.view");
  await assertEmployeeAccess(db, ctx, employeeId);
  const emp = await getOrgEmployee(db, ctx, employeeId);
  const programs = await db.select().from(learningPrograms).where(and(eq(learningPrograms.orgId, ctx.orgId), eq(learningPrograms.isActive, true)));
  const mine = await db.select({ programId: enrollments.programId, status: enrollments.status }).from(enrollments).where(eq(enrollments.employeeId, employeeId));
  const taken = new Set(mine.filter((m) => m.status !== "withdrawn").map((m) => m.programId));
  type Gap = { competencyId: string; name: string; nameAr: string | null; current: number | null; required: number; origin: "position" | "succession"; position?: string; ref?: string | null };
  const gaps: Gap[] = [];
  if (emp.positionId) {
    for (const f of await positionFit(db, ctx.orgId, emp.positionId, emp.id)) {
      if (f.currentLevel != null && f.currentLevel < f.requiredLevel) gaps.push({ competencyId: f.competencyId, name: f.name, nameAr: f.nameAr, current: f.currentLevel, required: f.requiredLevel, origin: "position", ref: f.assessmentId });
    }
  }
  const seesSuccession = employeeId !== ctx.employeeId && (can(ctx, "succession.view") || ctx.role === "manager");
  if (seesSuccession) {
    for (const n of await employeeNominations(db, ctx.orgId, employeeId)) {
      if (!["nominated", "approved"].includes(n.status)) continue;
      for (const f of n.gaps) {
        if ((f.currentLevel ?? 0) >= f.requiredLevel || gaps.some((g) => g.competencyId === f.competencyId)) continue;
        gaps.push({ competencyId: f.competencyId, name: f.name, nameAr: f.nameAr, current: f.currentLevel, required: f.requiredLevel, origin: "succession", position: n.positionTitle, ref: n.id });
      }
    }
  }
  const lna = await db.select().from(lnaGaps).where(and(eq(lnaGaps.orgId, ctx.orgId), eq(lnaGaps.employeeId, employeeId)));
  const causes = lna.length ? await db.select().from(lnaRootCauses).where(inArray(lnaRootCauses.gapId, lna.map((g) => g.id))) : [];
  const out = [];
  for (const g of gaps) {
    const gapLna = lna.find((l) => l.competencyId === g.competencyId);
    const suitability = trainingSuitability(causes.filter((c) => c.gapId === gapLna?.id).map((c) => ({ category: c.category as RootCause, confidence: c.confidence })));
    for (const p of programs.filter((p) => p.competencyId === g.competencyId && !taken.has(p.id))) {
      out.push({ program: { id: p.id, title: p.title, titleAr: p.titleAr, programType: p.programType, durationHours: p.durationHours }, gap: g, suitability, lnaGapId: gapLna?.id ?? null });
    }
  }
  return out.sort((a, b) => Number(a.suitability === "not_indicated") - Number(b.suitability === "not_indicated") || b.gap.required - (b.gap.current ?? 0) - (a.gap.required - (a.gap.current ?? 0)));
}
