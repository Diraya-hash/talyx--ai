// Priority 1: enterprise configuration. Every change persists, is audited, and
// feeds the business rules that read it (categories → intelligence rules,
// rating scales → review scoring, structure → reporting lines and gaps).

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  competencies,
  competencyCategories,
  departments,
  employees,
  memberships,
  positionCompetencies,
  positions,
  proficiencyLevels,
  ratingScales,
  reviewCycles,
  sessions,
  talentFrameworks,
  users,
} from "@/db/schema";
import { DomainError } from "@/domain/performance";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict } from "../errors";
import { requirePermission } from "../rbac";
import { assertRefs, first, getOrgEmployee, positionOf } from "./shared";

const uuid = z.string().uuid();
const categoryType = z.enum(["leadership", "technical", "behavioral", "strategic", "functional"]);

// ---------- Competency categories ----------

export async function listCategories(db: Executor, ctx: Ctx) {
  return db.select().from(competencyCategories).where(eq(competencyCategories.orgId, ctx.orgId)).orderBy(asc(competencyCategories.sortOrder), asc(competencyCategories.name));
}

export const categoryInput = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,30}$/),
  name: z.string().trim().min(2).max(80),
  nameAr: z.string().trim().max(80).optional().nullable(),
  type: categoryType,
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export async function createCategory(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = categoryInput.parse(raw);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(competencyCategories).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "config.category.create", entityType: "competency_category", entityId: row.id, after: row });
    return row;
  });
}

export async function updateCategory(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = categoryInput.omit({ code: true }).partial().extend({ isActive: z.boolean().optional() }).parse(raw);
  const before = first(await db.select().from(competencyCategories).where(and(eq(competencyCategories.id, id), eq(competencyCategories.orgId, ctx.orgId))), "Category");
  return db.transaction(async (tx) => {
    const [row] = await tx.update(competencyCategories).set(input).where(eq(competencyCategories.id, id)).returning();
    // Re-typing a category re-types its competencies, so the rules follow the configuration.
    if (input.type && input.type !== before.type) {
      await tx.update(competencies).set({ category: input.type }).where(eq(competencies.categoryId, id));
    }
    await audit(tx, ctx, { action: "config.category.update", entityType: "competency_category", entityId: id, before, after: row });
    return row;
  });
}

// ---------- Proficiency levels ----------

export async function listProficiencyLevels(db: Executor, ctx: Ctx) {
  return db.select().from(proficiencyLevels).where(eq(proficiencyLevels.orgId, ctx.orgId)).orderBy(asc(proficiencyLevels.level));
}

export const proficiencyInput = z.object({
  levels: z
    .array(z.object({ level: z.number().int().min(1).max(5), label: z.string().trim().min(2).max(60), labelAr: z.string().trim().max(60).optional().nullable(), description: z.string().trim().max(500).optional().nullable() }))
    .length(5),
});

/** The scale stays 1–5 (gap and priority maths depend on it); labels and descriptions are configurable. */
export async function setProficiencyLevels(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const { levels } = proficiencyInput.parse(raw);
  if (new Set(levels.map((l) => l.level)).size !== 5) throw new DomainError("invalid_scale", "Provide each level from 1 to 5 exactly once.");
  return db.transaction(async (tx) => {
    const before = await listProficiencyLevels(tx, ctx);
    for (const l of levels) {
      await tx
        .insert(proficiencyLevels)
        .values({ ...l, orgId: ctx.orgId })
        .onConflictDoUpdate({ target: [proficiencyLevels.orgId, proficiencyLevels.level], set: { label: l.label, labelAr: l.labelAr ?? null, description: l.description ?? null } });
    }
    await audit(tx, ctx, { action: "config.proficiency.set", entityType: "proficiency_scale", before, after: levels });
    return listProficiencyLevels(tx, ctx);
  });
}

// ---------- Competencies ----------

export const competencyUpdateInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  categoryId: uuid.optional(),
  kind: z.enum(["competency", "skill"]).optional(),
  isActive: z.boolean().optional(),
  levelDescriptors: z.partialRecord(z.enum(["1", "2", "3", "4", "5"]), z.string().max(500)).optional().nullable(),
});

export async function resolveCategoryType(db: Executor, ctx: Ctx, categoryId: string) {
  const c = first(await db.select().from(competencyCategories).where(and(eq(competencyCategories.id, categoryId), eq(competencyCategories.orgId, ctx.orgId))), "Category");
  if (!c.isActive) throw new DomainError("inactive_category", "This category is inactive.");
  return c.type;
}

export async function updateCompetency(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = competencyUpdateInput.parse(raw);
  const before = first(await db.select().from(competencies).where(and(eq(competencies.id, id), eq(competencies.orgId, ctx.orgId))), "Competency");
  const category = input.categoryId ? await resolveCategoryType(db, ctx, input.categoryId) : undefined;
  return db.transaction(async (tx) => {
    const [row] = await tx.update(competencies).set({ ...input, ...(category ? { category } : {}) }).where(eq(competencies.id, id)).returning();
    await audit(tx, ctx, { action: "config.competency.update", entityType: "competency", entityId: id, before, after: row });
    return row;
  });
}

// ---------- Rating scales ----------

const pointsSchema = z
  .array(z.object({ value: z.number().int(), label: z.string().trim().min(2).max(60), labelAr: z.string().trim().max(60).optional(), description: z.string().trim().max(300).optional() }))
  .min(3)
  .max(10)
  .refine((pts) => pts.every((p, i) => p.value === i + 1), "Points must be numbered 1, 2, 3… in order.");

export const scaleInput = z.object({ name: z.string().trim().min(2).max(80), nameAr: z.string().trim().max(80).optional().nullable(), points: pointsSchema });

export async function listRatingScales(db: Executor, ctx: Ctx) {
  return db.select().from(ratingScales).where(eq(ratingScales.orgId, ctx.orgId)).orderBy(asc(ratingScales.name));
}

export async function createRatingScale(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "cycle.manage");
  const input = scaleInput.parse(raw);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(ratingScales).values({ ...input, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "config.rating_scale.create", entityType: "rating_scale", entityId: row.id, after: row });
    return row;
  });
}

/** Labels can always change; the number of points cannot once a non-draft cycle uses the scale. */
export async function updateRatingScale(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "cycle.manage");
  const input = scaleInput.partial().extend({ isActive: z.boolean().optional() }).parse(raw);
  const before = first(await db.select().from(ratingScales).where(and(eq(ratingScales.id, id), eq(ratingScales.orgId, ctx.orgId))), "Rating scale");
  if (input.points && input.points.length !== before.points.length) {
    const used = await db.select({ id: reviewCycles.id }).from(reviewCycles).where(and(eq(reviewCycles.ratingScaleId, id), ne(reviewCycles.status, "draft")));
    if (used.length) throw conflict("This scale is used by a live cycle; its number of points cannot change. Create a new scale instead.");
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.update(ratingScales).set(input).where(eq(ratingScales.id, id)).returning();
    if (input.points) {
      await tx.update(reviewCycles).set({ ratingScaleMax: input.points.length }).where(and(eq(reviewCycles.ratingScaleId, id), eq(reviewCycles.status, "draft")));
    }
    await audit(tx, ctx, { action: "config.rating_scale.update", entityType: "rating_scale", entityId: id, before, after: row });
    return row;
  });
}

export async function scaleForCycle(db: Executor, cycle: { ratingScaleId: string | null; ratingScaleMax: number }) {
  if (cycle.ratingScaleId) {
    const [s] = await db.select().from(ratingScales).where(eq(ratingScales.id, cycle.ratingScaleId));
    if (s) return s.points;
  }
  return Array.from({ length: cycle.ratingScaleMax }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
}

// ---------- Review cycle configuration ----------

export const cycleUpdateInput = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  periodStart: z.string().date().optional(),
  periodEnd: z.string().date().optional(),
  goalsWeight: z.number().min(0).max(1).optional(),
  ratingScaleId: uuid.optional(),
});

/** Settings are editable before reviews open; the scale only while the cycle is a draft. */
export async function updateCycle(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "cycle.manage");
  const input = cycleUpdateInput.parse(raw);
  const before = first(await db.select().from(reviewCycles).where(and(eq(reviewCycles.id, id), eq(reviewCycles.orgId, ctx.orgId))), "Review cycle");
  if (!["draft", "goal_setting"].includes(before.status)) throw conflict("Cycle settings are locked once reviews are open.");
  if (input.ratingScaleId && before.status !== "draft") throw conflict("The rating scale can only change while the cycle is a draft.");
  const start = input.periodStart ?? before.periodStart;
  const end = input.periodEnd ?? before.periodEnd;
  if (end <= start) throw new DomainError("invalid_period", "The period must end after it starts.");
  let ratingScaleMax: number | undefined;
  if (input.ratingScaleId) {
    const scale = first(await db.select().from(ratingScales).where(and(eq(ratingScales.id, input.ratingScaleId), eq(ratingScales.orgId, ctx.orgId))), "Rating scale");
    ratingScaleMax = scale.points.length;
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.update(reviewCycles).set({ ...input, ...(ratingScaleMax ? { ratingScaleMax } : {}) }).where(eq(reviewCycles.id, id)).returning();
    await audit(tx, ctx, { action: "config.cycle.update", entityType: "review_cycle", entityId: id, before, after: row });
    return row;
  });
}

// ---------- Organization structure ----------

async function assertNoCycle(db: Executor, table: "departments" | "positions" | "employees", id: string, parentId: string) {
  const t = table === "departments" ? departments : table === "positions" ? positions : employees;
  const parentCol = table === "departments" ? departments.parentId : table === "positions" ? positions.reportsToPositionId : employees.managerId;
  let cursor: string | null = parentId;
  for (let i = 0; cursor && i < 100; i++) {
    if (cursor === id) throw new DomainError("cycle", "This change would create a circular reporting line.");
    const [row] = await db.select({ parent: parentCol }).from(t).where(eq(t.id, cursor));
    cursor = row?.parent ?? null;
  }
}

export const departmentUpdateInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().max(120).optional().nullable(),
  parentId: uuid.nullable().optional(),
});

export async function updateDepartment(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = departmentUpdateInput.parse(raw);
  const before = first(await db.select().from(departments).where(and(eq(departments.id, id), eq(departments.orgId, ctx.orgId))), "Department");
  if (input.parentId) {
    await assertRefs(db, ctx, { department: input.parentId });
    await assertNoCycle(db, "departments", id, input.parentId);
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.update(departments).set(input).where(and(eq(departments.id, id), eq(departments.orgId, ctx.orgId))).returning();
    await audit(tx, ctx, { action: "config.department.update", entityType: "department", entityId: id, before, after: row });
    return row;
  });
}

export const positionUpdateInput = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  titleAr: z.string().trim().max(160).optional().nullable(),
  grade: z.string().trim().max(20).optional().nullable(),
  departmentId: uuid.nullable().optional(),
  reportsToPositionId: uuid.nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function updatePosition(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = positionUpdateInput.parse(raw);
  const before = await positionOf(db, ctx.orgId, id);
  await assertRefs(db, ctx, { department: input.departmentId, position: input.reportsToPositionId });
  if (input.reportsToPositionId) await assertNoCycle(db, "positions", id, input.reportsToPositionId);
  if (input.isActive === false) {
    const holders = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.positionId, id), eq(employees.status, "active")));
    if (holders.length) throw conflict("Reassign the incumbent before deactivating this position.");
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.update(positions).set(input).where(and(eq(positions.id, id), eq(positions.orgId, ctx.orgId))).returning();
    await audit(tx, ctx, { action: "config.position.update", entityType: "position", entityId: id, before, after: row });
    return row;
  });
}

export const employeeUpdateInput = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  fullNameAr: z.string().trim().max(160).optional().nullable(),
  email: z.string().trim().toLowerCase().email().optional(),
  departmentId: uuid.nullable().optional(),
  positionId: uuid.nullable().optional(),
  managerId: uuid.nullable().optional(),
  hireDate: z.string().date().nullable().optional(),
  status: z.enum(["active", "on_leave", "terminated"]).optional(),
});

/**
 * Assignment changes (manager, position, department) take effect immediately
 * in reporting-line permissions, competency gaps and succession incumbency.
 * Termination also deactivates the linked account and ends its sessions.
 */
export async function updateEmployee(db: DB, ctx: Ctx, id: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = employeeUpdateInput.parse(raw);
  const before = await getOrgEmployee(db, ctx, id);
  await assertRefs(db, ctx, { department: input.departmentId, position: input.positionId, employee: input.managerId });
  if (input.managerId) await assertNoCycle(db, "employees", id, input.managerId);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(employees).set({ ...input, updatedAt: new Date() }).where(and(eq(employees.id, id), eq(employees.orgId, ctx.orgId))).returning();
    if (input.status === "terminated" && before.status !== "terminated") {
      const linked = await tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.employeeId, id)));
      const ids = linked.map((l) => l.userId);
      if (ids.length) {
        await tx.update(users).set({ isActive: false }).where(inArray(users.id, ids));
        await tx.delete(sessions).where(inArray(sessions.userId, ids));
      }
    }
    await audit(tx, ctx, { action: "config.employee.update", entityType: "employee", entityId: id, before, after: row });
    return row;
  });
}

// ---------- 9-box framework history ----------

export async function listFrameworks(db: Executor, ctx: Ctx) {
  return db.select().from(talentFrameworks).where(eq(talentFrameworks.orgId, ctx.orgId)).orderBy(desc(talentFrameworks.createdAt));
}

/** All position requirements in the organization (for the requirements editor). */
export async function listPositionRequirements(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db.select().from(positionCompetencies).where(eq(positionCompetencies.orgId, ctx.orgId));
}

/** Every position including inactive ones (admin view). */
export async function listAllPositions(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.configure");
  return db.select().from(positions).where(eq(positions.orgId, ctx.orgId)).orderBy(asc(positions.title));
}
