// Domain E: Individual development plans.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  competencies,
  developmentActions,
  employees,
  idpFeedback,
  idpMilestones,
  idpObjectives,
  idps,
  learningPrograms,
  positions,
  successionPlans,
  successorNominations,
  users,
} from "@/db/schema";
import {
  assertCompletion,
  assertSubmittable,
  developmentMix,
  METHOD_BUCKET,
  overdue,
  planProgress,
  validateAction,
  type ActionStatus,
  type DevelopmentMethod,
} from "@/domain/idp";
import { DomainError } from "@/domain/performance";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertEmployeeAccess, can, requirePermission } from "../rbac";
import { assertRefs, assertSourceRef, first, getOrgEmployee, positionFit, todayISO } from "./shared";

const uuid = z.string().uuid();

/** The employee's working IDP (draft/submitted/active), created as a draft if none exists. */
export async function ensureWorkingIdp(tx: Executor, ctx: Ctx, employeeId: string) {
  const [existing] = await tx
    .select()
    .from(idps)
    .where(and(eq(idps.orgId, ctx.orgId), eq(idps.employeeId, employeeId), inArray(idps.status, ["draft", "submitted", "active"])))
    .orderBy(desc(idps.createdAt))
    .limit(1);
  if (existing) return existing;
  const emp = first(await tx.select().from(employees).where(and(eq(employees.id, employeeId), eq(employees.orgId, ctx.orgId))), "Employee");
  const [row] = await tx
    .insert(idps)
    .values({
      orgId: ctx.orgId,
      employeeId,
      title: `Development plan ${new Date().getFullYear()}`,
      careerAspiration: emp.careerAspiration,
      createdBy: ctx.userId,
    })
    .returning();
  await audit(tx, ctx, { action: "idp.create", entityType: "idp", entityId: row.id, after: row });
  return row;
}

async function loadIdp(db: Executor, ctx: Ctx, idpId: string) {
  const idp = first(await db.select().from(idps).where(and(eq(idps.id, idpId), eq(idps.orgId, ctx.orgId))), "Development plan");
  await assertEmployeeAccess(db, ctx, idp.employeeId);
  return idp;
}

function assertPlanEditable(idp: { status: string }) {
  if (idp.status === "completed" || idp.status === "cancelled") throw conflict("Closed plans cannot be changed.");
}

export async function listIdps(db: Executor, ctx: Ctx, employeeId: string) {
  requirePermission(ctx, "idp.manage");
  await assertEmployeeAccess(db, ctx, employeeId);
  return db.select().from(idps).where(and(eq(idps.orgId, ctx.orgId), eq(idps.employeeId, employeeId))).orderBy(desc(idps.createdAt));
}

export const createIdpInput = z.object({
  employeeId: uuid,
  title: z.string().trim().min(3).max(200),
  careerAspiration: z.string().trim().max(2000).optional().nullable(),
});

export async function createIdp(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "idp.manage");
  const input = createIdpInput.parse(raw);
  await assertEmployeeAccess(db, ctx, input.employeeId);
  const open = await db
    .select({ id: idps.id })
    .from(idps)
    .where(and(eq(idps.employeeId, input.employeeId), inArray(idps.status, ["draft", "submitted", "active"])));
  if (open.length) throw conflict("This employee already has an open development plan.");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(idps).values({ ...input, orgId: ctx.orgId, createdBy: ctx.userId }).returning();
    await audit(tx, ctx, { action: "idp.create", entityType: "idp", entityId: row.id, after: row });
    return row;
  });
}

export async function getIdp(db: Executor, ctx: Ctx, idpId: string) {
  const idp = await loadIdp(db, ctx, idpId);
  const employee = await getOrgEmployee(db, ctx, idp.employeeId);
  const objectives = await db
    .select({ o: idpObjectives, competencyName: competencies.name, competencyNameAr: competencies.nameAr })
    .from(idpObjectives)
    .leftJoin(competencies, eq(competencies.id, idpObjectives.competencyId))
    .where(eq(idpObjectives.idpId, idpId))
    .orderBy(asc(idpObjectives.createdAt));
  const actions = await db
    .select({ a: developmentActions, ownerName: employees.fullName, ownerNameAr: employees.fullNameAr, programTitle: learningPrograms.title })
    .from(developmentActions)
    .leftJoin(employees, eq(employees.id, developmentActions.ownerEmployeeId))
    .leftJoin(learningPrograms, eq(learningPrograms.id, developmentActions.learningProgramId))
    .where(eq(developmentActions.idpId, idpId))
    .orderBy(asc(developmentActions.dueDate));
  const milestones = await db.select().from(idpMilestones).where(eq(idpMilestones.idpId, idpId)).orderBy(asc(idpMilestones.dueDate));
  const fb = await db
    .select({ f: idpFeedback, author: users.displayName })
    .from(idpFeedback)
    .leftJoin(users, eq(users.id, idpFeedback.authorUserId))
    .where(eq(idpFeedback.idpId, idpId))
    .orderBy(desc(idpFeedback.createdAt));
  const today = todayISO();
  const flatActions = actions.map((a) => ({
    ...a.a,
    ownerName: a.ownerName,
    ownerNameAr: a.ownerNameAr,
    programTitle: a.programTitle,
    bucket: METHOD_BUCKET[a.a.method as DevelopmentMethod],
    overdue: overdue({ status: a.a.status as ActionStatus, dueDate: a.a.dueDate }, today),
  }));
  const isSubject = idp.employeeId === ctx.employeeId;
  return {
    idp,
    employee: { id: employee.id, fullName: employee.fullName, fullNameAr: employee.fullNameAr, careerAspiration: employee.careerAspiration },
    objectives: objectives.map((o) => ({
      ...o.o,
      competencyName: o.competencyName,
      competencyNameAr: o.competencyNameAr,
      actions: flatActions.filter((a) => a.objectiveId === o.o.id),
    })),
    milestones,
    feedback: fb.map((f) => ({ ...f.f, author: f.author })),
    progress: planProgress(flatActions.map((a) => ({ status: a.status as ActionStatus, progress: a.progress }))),
    mix: developmentMix(flatActions.filter((a) => a.status !== "cancelled").map((a) => a.method as DevelopmentMethod)),
    permissions: {
      canEdit: idp.status !== "completed" && idp.status !== "cancelled",
      canSubmit: idp.status === "draft",
      canApprove: idp.status === "submitted" && can(ctx, "idp.approve") && !isSubject,
      canEvaluate: idp.status === "active" && can(ctx, "idp.approve") && !isSubject,
      canGiveFeedback: !isSubject && ctx.role !== "employee",
    },
  };
}

export const objectiveInput = z.object({
  title: z.string().trim().min(3).max(300),
  competencyId: uuid.optional().nullable(),
  source: z.enum(["performance", "competency_gap", "skill_gap", "career_aspiration", "talent_assessment", "succession", "lna", "manual"]),
  sourceRef: uuid.optional().nullable(),
  currentLevel: z.number().int().min(1).max(5).optional().nullable(),
  targetLevel: z.number().int().min(1).max(5).optional().nullable(),
});

export async function addObjective(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  requirePermission(ctx, "idp.manage");
  const input = objectiveInput.parse(raw);
  const idp = await loadIdp(db, ctx, idpId);
  assertPlanEditable(idp);
  if (input.currentLevel && input.targetLevel && input.targetLevel <= input.currentLevel) {
    throw new DomainError("invalid_objective", "The target level must be above the current level.");
  }
  await assertRefs(db, ctx, { competency: input.competencyId });
  await assertSourceRef(db, ctx, "idp", input.source, input.sourceRef);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(idpObjectives).values({ ...input, idpId, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "idp.objective.add", entityType: "idp", entityId: idpId, after: row });
    return row;
  });
}

/**
 * Propose objectives from TALYX data: competency gaps for the current
 * position, gaps for every position the employee is nominated for, and the
 * stated career aspiration. Returns proposals only; nothing is written.
 */
export async function proposeObjectives(db: Executor, ctx: Ctx, idpId: string) {
  const idp = await loadIdp(db, ctx, idpId);
  const emp = await getOrgEmployee(db, ctx, idp.employeeId);
  const existing = await db.select().from(idpObjectives).where(eq(idpObjectives.idpId, idpId));
  const covered = new Set(existing.map((o) => o.competencyId).filter(Boolean));
  const proposals: (z.infer<typeof objectiveInput> & { reason: string })[] = [];
  if (emp.positionId) {
    for (const f of await positionFit(db, ctx.orgId, emp.positionId, emp.id)) {
      if (f.currentLevel == null || f.currentLevel >= f.requiredLevel || covered.has(f.competencyId)) continue;
      covered.add(f.competencyId);
      proposals.push({
        title: `Raise ${f.name} from ${f.currentLevel} to ${f.requiredLevel}`,
        competencyId: f.competencyId,
        source: f.category === "technical" || f.category === "functional" ? "skill_gap" : "competency_gap",
        sourceRef: f.assessmentId,
        currentLevel: f.currentLevel,
        targetLevel: f.requiredLevel,
        reason: `Current position requires level ${f.requiredLevel}; latest assessment is ${f.currentLevel}.`,
      });
    }
  }
  const noms = await db
    .select({ n: successorNominations, positionId: successionPlans.positionId, title: positions.title })
    .from(successorNominations)
    .innerJoin(successionPlans, eq(successionPlans.id, successorNominations.planId))
    .innerJoin(positions, eq(positions.id, successionPlans.positionId))
    .where(and(eq(successorNominations.employeeId, emp.id), inArray(successorNominations.status, ["nominated", "approved"])));
  // Succession data is HR-only; employees do not see why proposals exist for target roles.
  if (can(ctx, "succession.view") || ctx.role === "manager") {
    for (const n of noms) {
      for (const f of await positionFit(db, ctx.orgId, n.positionId, emp.id)) {
        if ((f.currentLevel ?? 0) >= f.requiredLevel || covered.has(f.competencyId)) continue;
        covered.add(f.competencyId);
        proposals.push({
          title: `Build ${f.name} to level ${f.requiredLevel} for ${n.title}`,
          competencyId: f.competencyId,
          source: "succession",
          sourceRef: n.n.id,
          currentLevel: f.currentLevel,
          targetLevel: f.requiredLevel,
          reason: `Successor nomination for ${n.title} requires level ${f.requiredLevel}; current ${f.currentLevel ?? "not assessed"}.`,
        });
      }
    }
  }
  if (emp.careerAspiration && !existing.some((o) => o.source === "career_aspiration")) {
    proposals.push({ title: `Career aspiration: ${emp.careerAspiration.slice(0, 200)}`, source: "career_aspiration", reason: "Stated by the employee." });
  }
  return proposals;
}

export const actionInput = z.object({
  objectiveId: uuid,
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(2000),
  method: z.enum(["stretch_assignment", "job_rotation", "on_the_job_project", "coaching", "mentoring", "peer_learning", "formal_learning", "certification"]),
  ownerEmployeeId: uuid.optional().nullable(),
  learningProgramId: uuid.optional().nullable(),
  startDate: z.string().date(),
  dueDate: z.string().date(),
  successCriteria: z.string().trim().max(1000),
});

export async function addAction(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  requirePermission(ctx, "idp.manage");
  const input = actionInput.parse(raw);
  validateAction(input);
  const idp = await loadIdp(db, ctx, idpId);
  assertPlanEditable(idp);
  first(await db.select().from(idpObjectives).where(and(eq(idpObjectives.id, input.objectiveId), eq(idpObjectives.idpId, idpId))), "Objective");
  await assertRefs(db, ctx, { employee: input.ownerEmployeeId, learningProgram: input.learningProgramId });
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(developmentActions)
      .values({ ...input, idpId, orgId: ctx.orgId, ownerEmployeeId: input.ownerEmployeeId ?? idp.employeeId })
      .returning();
    await audit(tx, ctx, { action: "idp.action.add", entityType: "idp", entityId: idpId, after: row });
    return row;
  });
}

export const actionUpdateInput = z.object({
  status: z.enum(["not_started", "in_progress", "completed", "blocked", "cancelled"]).optional(),
  progress: z.number().int().min(0).max(100).optional(),
  completionEvidence: z.string().trim().max(2000).optional().nullable(),
});

export async function updateAction(db: DB, ctx: Ctx, actionId: string, raw: unknown) {
  requirePermission(ctx, "idp.manage");
  const input = actionUpdateInput.parse(raw);
  const action = first(await db.select().from(developmentActions).where(and(eq(developmentActions.id, actionId), eq(developmentActions.orgId, ctx.orgId))), "Action");
  const idp = await loadIdp(db, ctx, action.idpId);
  assertPlanEditable(idp);
  const status = (input.status ?? action.status) as ActionStatus;
  const evidence = input.completionEvidence !== undefined ? input.completionEvidence : action.completionEvidence;
  assertCompletion(status, evidence);
  const patch = {
    ...input,
    progress: status === "completed" ? 100 : (input.progress ?? action.progress),
    completedAt: status === "completed" ? (action.completedAt ?? new Date()) : null,
  };
  return db.transaction(async (tx) => {
    const [row] = await tx.update(developmentActions).set(patch).where(eq(developmentActions.id, actionId)).returning();
    await audit(tx, ctx, {
      action: "idp.action.update",
      entityType: "development_action",
      entityId: actionId,
      before: { status: action.status, progress: action.progress },
      after: { status: row.status, progress: row.progress },
    });
    return row;
  });
}

export async function addMilestone(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  requirePermission(ctx, "idp.manage");
  const input = z.object({ title: z.string().trim().min(3).max(200), dueDate: z.string().date() }).parse(raw);
  const idp = await loadIdp(db, ctx, idpId);
  assertPlanEditable(idp);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(idpMilestones).values({ ...input, idpId, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "idp.milestone.add", entityType: "idp", entityId: idpId, after: row });
    return row;
  });
}

export async function achieveMilestone(db: DB, ctx: Ctx, milestoneId: string) {
  requirePermission(ctx, "idp.manage");
  const m = first(await db.select().from(idpMilestones).where(and(eq(idpMilestones.id, milestoneId), eq(idpMilestones.orgId, ctx.orgId))), "Milestone");
  const idp = await loadIdp(db, ctx, m.idpId);
  assertPlanEditable(idp);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(idpMilestones).set({ achievedAt: new Date() }).where(eq(idpMilestones.id, milestoneId)).returning();
    await audit(tx, ctx, { action: "idp.milestone.achieve", entityType: "idp", entityId: m.idpId, after: row });
    return row;
  });
}

export async function submitIdp(db: DB, ctx: Ctx, idpId: string) {
  requirePermission(ctx, "idp.manage");
  const idp = await loadIdp(db, ctx, idpId);
  if (idp.status !== "draft") throw conflict("Only draft plans can be submitted.");
  const objs = await db.select({ id: idpObjectives.id }).from(idpObjectives).where(eq(idpObjectives.idpId, idpId));
  const acts = await db.select({ objectiveId: developmentActions.objectiveId }).from(developmentActions).where(eq(developmentActions.idpId, idpId));
  assertSubmittable(objs.map((o) => ({ id: o.id, actionCount: acts.filter((a) => a.objectiveId === o.id).length })));
  return setIdpStatus(db, ctx, idp, { status: "submitted" });
}

/** Approval by the line manager or HR, never by the plan's subject. */
export async function approveIdp(db: DB, ctx: Ctx, idpId: string) {
  requirePermission(ctx, "idp.approve");
  const idp = await loadIdp(db, ctx, idpId);
  if (idp.employeeId === ctx.employeeId) throw forbidden("You cannot approve your own development plan.");
  if (idp.status !== "submitted") throw conflict("Only submitted plans can be approved.");
  return setIdpStatus(db, ctx, idp, { status: "active", approvedBy: ctx.userId, approvedAt: new Date() });
}

export async function returnIdp(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  requirePermission(ctx, "idp.approve");
  const { comment } = z.object({ comment: z.string().trim().min(10).max(2000) }).parse(raw);
  const idp = await loadIdp(db, ctx, idpId);
  if (idp.employeeId === ctx.employeeId) throw forbidden();
  if (idp.status !== "submitted") throw conflict("Only submitted plans can be returned.");
  await db.insert(idpFeedback).values({ orgId: ctx.orgId, idpId, authorUserId: ctx.userId, body: comment });
  return setIdpStatus(db, ctx, idp, { status: "draft" }, comment);
}

export const evaluationInput = z.object({
  effectivenessRating: z.number().int().min(1).max(5),
  effectivenessNote: z.string().trim().min(20).max(4000),
});

/** Close an active plan with an effectiveness evaluation. */
export async function evaluateIdp(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  requirePermission(ctx, "idp.approve");
  const input = evaluationInput.parse(raw);
  const idp = await loadIdp(db, ctx, idpId);
  if (idp.employeeId === ctx.employeeId) throw forbidden("You cannot evaluate your own development plan.");
  if (idp.status !== "active") throw conflict("Only active plans can be evaluated.");
  return setIdpStatus(db, ctx, idp, { status: "completed", ...input }, input.effectivenessNote);
}

async function setIdpStatus(db: DB, ctx: Ctx, idp: typeof idps.$inferSelect, patch: Partial<typeof idps.$inferInsert>, reason?: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(idps).set({ ...patch, updatedAt: new Date() }).where(eq(idps.id, idp.id)).returning();
    await audit(tx, ctx, { action: `idp.${row.status}`, entityType: "idp", entityId: idp.id, before: { status: idp.status }, after: { status: row.status }, reason });
    return row;
  });
}

export async function addIdpFeedback(db: DB, ctx: Ctx, idpId: string, raw: unknown) {
  const { body } = z.object({ body: z.string().trim().min(5).max(2000) }).parse(raw);
  const idp = await loadIdp(db, ctx, idpId);
  if (idp.employeeId === ctx.employeeId || ctx.role === "employee") throw forbidden("Plan feedback comes from the manager or HR.");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(idpFeedback).values({ orgId: ctx.orgId, idpId, authorUserId: ctx.userId, body }).returning();
    await audit(tx, ctx, { action: "idp.feedback", entityType: "idp", entityId: idpId, after: { id: row.id } });
    return row;
  });
}

/** Org / team overview of development activity. */
export async function idpOverview(db: Executor, ctx: Ctx, employeeIds: string[] | "all") {
  if (employeeIds !== "all" && employeeIds.length === 0) return [];
  const rows = await db
    .select({ idp: idps, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(idps)
    .innerJoin(employees, eq(employees.id, idps.employeeId))
    .where(and(eq(idps.orgId, ctx.orgId), ...(employeeIds === "all" ? [] : [inArray(idps.employeeId, employeeIds)])))
    .orderBy(desc(idps.updatedAt));
  const acts = rows.length
    ? await db
        .select({ idpId: developmentActions.idpId, status: developmentActions.status, progress: developmentActions.progress, dueDate: developmentActions.dueDate, method: developmentActions.method })
        .from(developmentActions)
        .where(inArray(developmentActions.idpId, rows.map((r) => r.idp.id)))
    : [];
  const today = todayISO();
  return rows.map((r) => {
    const a = acts.filter((x) => x.idpId === r.idp.id);
    return {
      ...r.idp,
      fullName: r.fullName,
      fullNameAr: r.fullNameAr,
      actionCount: a.length,
      overdueCount: a.filter((x) => overdue({ status: x.status as ActionStatus, dueDate: x.dueDate }, today)).length,
      progress: planProgress(a.map((x) => ({ status: x.status as ActionStatus, progress: x.progress }))),
      mix: developmentMix(a.filter((x) => x.status !== "cancelled").map((x) => x.method as DevelopmentMethod)).mix,
    };
  });
}
