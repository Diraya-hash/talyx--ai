// Foundation: organization structure, people, competency framework, audit.

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  auditLogs,
  competencies,
  competencyAssessments,
  departments,
  employees,
  positionCompetencies,
  positions,
  users,
} from "@/db/schema";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { forbidden } from "../errors";
import { assertEmployeeAccess, requirePermission, visibleEmployeeIds } from "../rbac";
import { assertRefs, getOrgEmployee, positionFit, positionOf } from "./shared";
import { resolveCategoryType } from "./config";

const uuid = z.string().uuid();

// ---------- Departments & positions ----------

export async function listDepartments(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db.select().from(departments).where(eq(departments.orgId, ctx.orgId)).orderBy(asc(departments.name));
}

export const departmentInput = z.object({
  name: z.string().trim().min(2).max(120),
  nameAr: z.string().trim().max(120).optional().nullable(),
  parentId: uuid.optional().nullable(),
});

export async function createDepartment(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = departmentInput.parse(raw);
  await assertRefs(db, ctx, { department: input.parentId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(departments).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "department.create", entityType: "department", entityId: row.id, after: row });
    return row;
  });
}

export async function listPositions(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  const rows = await db
    .select({
      id: positions.id,
      title: positions.title,
      titleAr: positions.titleAr,
      grade: positions.grade,
      departmentId: positions.departmentId,
      departmentName: departments.name,
      departmentNameAr: departments.nameAr,
      reportsToPositionId: positions.reportsToPositionId,
    })
    .from(positions)
    .leftJoin(departments, eq(departments.id, positions.departmentId))
    .where(and(eq(positions.orgId, ctx.orgId), eq(positions.isActive, true)))
    .orderBy(asc(positions.title));
  const incumbents = await db
    .select({ id: employees.id, positionId: employees.positionId, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(employees)
    .where(and(eq(employees.orgId, ctx.orgId), eq(employees.status, "active")));
  return rows.map((p) => ({ ...p, incumbents: incumbents.filter((e) => e.positionId === p.id) }));
}

export const positionInput = z.object({
  title: z.string().trim().min(2).max(160),
  titleAr: z.string().trim().max(160).optional().nullable(),
  grade: z.string().trim().max(20).optional().nullable(),
  departmentId: uuid.optional().nullable(),
  reportsToPositionId: uuid.optional().nullable(),
});

export async function createPosition(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = positionInput.parse(raw);
  await assertRefs(db, ctx, { department: input.departmentId, position: input.reportsToPositionId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(positions).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "position.create", entityType: "position", entityId: row.id, after: row });
    return row;
  });
}

export const requirementsInput = z.object({
  requirements: z.array(z.object({ competencyId: uuid, requiredLevel: z.number().int().min(1).max(5) })).max(40),
});

/** Replace a position's competency requirements (the profile every gap is measured against). */
export async function setPositionRequirements(db: DB, ctx: Ctx, positionId: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const { requirements } = requirementsInput.parse(raw);
  await positionOf(db, ctx.orgId, positionId);
  await assertRefs(db, ctx, { competency: requirements.map((r) => r.competencyId) });
  return db.transaction(async (tx) => {
    const before = await tx.select().from(positionCompetencies).where(eq(positionCompetencies.positionId, positionId));
    await tx.delete(positionCompetencies).where(eq(positionCompetencies.positionId, positionId));
    if (requirements.length) {
      await tx.insert(positionCompetencies).values(requirements.map((r) => ({ ...r, positionId, orgId: ctx.orgId })));
    }
    await audit(tx, ctx, {
      action: "position.requirements.set",
      entityType: "position",
      entityId: positionId,
      before,
      after: requirements,
    });
    return requirements;
  });
}

// ---------- People ----------

export async function listEmployees(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  const visible = await visibleEmployeeIds(db, ctx);
  if (visible !== "all" && visible.length === 0) return [];
  const where =
    visible === "all"
      ? eq(employees.orgId, ctx.orgId)
      : and(eq(employees.orgId, ctx.orgId), inArray(employees.id, visible));
  return db
    .select({
      id: employees.id,
      employeeNo: employees.employeeNo,
      fullName: employees.fullName,
      fullNameAr: employees.fullNameAr,
      email: employees.email,
      status: employees.status,
      managerId: employees.managerId,
      departmentId: employees.departmentId,
      departmentName: departments.name,
      departmentNameAr: departments.nameAr,
      positionId: employees.positionId,
      positionTitle: positions.title,
      positionTitleAr: positions.titleAr,
      hireDate: employees.hireDate,
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .where(where)
    .orderBy(asc(employees.fullName));
}

export async function getEmployee(db: Executor, ctx: Ctx, employeeId: string) {
  await assertEmployeeAccess(db, ctx, employeeId);
  const e = await getOrgEmployee(db, ctx, employeeId);
  const [position] = e.positionId ? await db.select().from(positions).where(eq(positions.id, e.positionId)) : [];
  const [department] = e.departmentId ? await db.select().from(departments).where(eq(departments.id, e.departmentId)) : [];
  const [manager] = e.managerId
    ? await db
        .select({ id: employees.id, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
        .from(employees)
        .where(eq(employees.id, e.managerId))
    : [];
  const fit = e.positionId ? await positionFit(db, ctx.orgId, e.positionId, e.id) : [];
  return { ...e, position: position ?? null, department: department ?? null, manager: manager ?? null, competencyFit: fit };
}

export const employeeInput = z.object({
  employeeNo: z.string().trim().min(1).max(40),
  fullName: z.string().trim().min(2).max(160),
  fullNameAr: z.string().trim().max(160).optional().nullable(),
  email: z.string().trim().toLowerCase().email(),
  departmentId: uuid.optional().nullable(),
  positionId: uuid.optional().nullable(),
  managerId: uuid.optional().nullable(),
  hireDate: z.string().date().optional().nullable(),
  careerAspiration: z.string().trim().max(2000).optional().nullable(),
});

export async function createEmployee(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = employeeInput.parse(raw);
  await assertRefs(db, ctx, { department: input.departmentId, position: input.positionId, employee: input.managerId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(employees).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "employee.create", entityType: "employee", entityId: row.id, after: row });
    return row;
  });
}

/** Employees may update their own career aspiration; everything else is admin-only. */
export async function updateCareerAspiration(db: DB, ctx: Ctx, employeeId: string, raw: unknown) {
  const { careerAspiration } = z.object({ careerAspiration: z.string().trim().max(2000) }).parse(raw);
  await assertEmployeeAccess(db, ctx, employeeId);
  const before = await getOrgEmployee(db, ctx, employeeId);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(employees)
      .set({ careerAspiration, updatedAt: new Date() })
      .where(and(eq(employees.id, employeeId), eq(employees.orgId, ctx.orgId)))
      .returning();
    await audit(tx, ctx, {
      action: "employee.aspiration.update",
      entityType: "employee",
      entityId: employeeId,
      before: { careerAspiration: before.careerAspiration },
      after: { careerAspiration },
    });
    return row;
  });
}

// ---------- Competency framework ----------

export async function listCompetencies(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db
    .select()
    .from(competencies)
    .where(and(eq(competencies.orgId, ctx.orgId), eq(competencies.isActive, true)))
    .orderBy(asc(competencies.category), asc(competencies.name));
}

export const competencyInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,20}$/),
  kind: z.enum(["competency", "skill"]).default("competency"),
  /** Configured category; its type drives the business rules. */
  categoryId: uuid,
  name: z.string().trim().min(2).max(120),
  nameAr: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  levelDescriptors: z.partialRecord(z.enum(["1", "2", "3", "4", "5"]), z.string().max(500)).optional().nullable(),
});

export async function createCompetency(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = competencyInput.parse(raw);
  const category = await resolveCategoryType(db, ctx, input.categoryId);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(competencies).values({ ...input, category, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "competency.create", entityType: "competency", entityId: row.id, after: row });
    return row;
  });
}

export const assessmentInput = z.object({
  competencyId: uuid,
  level: z.number().int().min(1).max(5),
  source: z.enum(["self", "manager", "assessment_centre"]),
  evidence: z.string().trim().min(10).max(2000),
});

/**
 * Record a proficiency assessment. Self-assessments are only on one's own
 * record; manager / assessment-centre ratings require a manager or HR role and
 * cannot be given to oneself.
 */
export async function recordCompetencyAssessment(db: DB, ctx: Ctx, employeeId: string, raw: unknown) {
  const input = assessmentInput.parse(raw);
  if (input.source === "self") {
    if (employeeId !== ctx.employeeId) throw forbidden("Self-assessments can only be recorded on your own record.");
  } else {
    if (ctx.role === "employee") throw forbidden();
    await assertEmployeeAccess(db, ctx, employeeId, { allowSelf: false });
  }
  await getOrgEmployee(db, ctx, employeeId);
  const [comp] = await db
    .select({ id: competencies.id })
    .from(competencies)
    .where(and(eq(competencies.id, input.competencyId), eq(competencies.orgId, ctx.orgId)));
  if (!comp) throw forbidden("Unknown competency.");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(competencyAssessments)
      .values({ ...input, employeeId, orgId: ctx.orgId, assessedBy: ctx.userId })
      .returning();
    await audit(tx, ctx, { action: "competency.assess", entityType: "employee", entityId: employeeId, after: row });
    return row;
  });
}

export async function competencyHistory(db: Executor, ctx: Ctx, employeeId: string) {
  await assertEmployeeAccess(db, ctx, employeeId);
  return db
    .select({
      id: competencyAssessments.id,
      competencyId: competencyAssessments.competencyId,
      competencyName: competencies.name,
      competencyNameAr: competencies.nameAr,
      level: competencyAssessments.level,
      source: competencyAssessments.source,
      evidence: competencyAssessments.evidence,
      assessedAt: competencyAssessments.assessedAt,
    })
    .from(competencyAssessments)
    .innerJoin(competencies, eq(competencies.id, competencyAssessments.competencyId))
    .where(and(eq(competencyAssessments.orgId, ctx.orgId), eq(competencyAssessments.employeeId, employeeId)))
    .orderBy(desc(competencyAssessments.assessedAt));
}

// ---------- Audit ----------

export async function listAudit(
  db: Executor,
  ctx: Ctx,
  filter: { entityType?: string; entityId?: string; limit?: number } = {}
) {
  requirePermission(ctx, "audit.view");
  const conds = [eq(auditLogs.orgId, ctx.orgId)];
  if (filter.entityType) conds.push(eq(auditLogs.entityType, filter.entityType));
  if (filter.entityId) conds.push(eq(auditLogs.entityId, filter.entityId));
  return db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      reason: auditLogs.reason,
      before: auditLogs.before,
      after: auditLogs.after,
      createdAt: auditLogs.createdAt,
      actor: users.displayName,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .where(and(...conds))
    .orderBy(desc(auditLogs.createdAt))
    .limit(Math.min(filter.limit ?? 100, 500));
}

/** All competencies including inactive ones (configuration view). */
export async function listAllCompetencies(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.configure");
  return db.select().from(competencies).where(eq(competencies.orgId, ctx.orgId)).orderBy(asc(competencies.name));
}
