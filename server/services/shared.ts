import { and, desc, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { competencies, competencyAssessments, employees, positionCompetencies, positions } from "@/db/schema";
import type { Ctx } from "../context";
import { notFound } from "../errors";

export function todayISO(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function first<T>(rows: T[], what: string): T {
  const r = rows[0];
  if (!r) throw notFound(what);
  return r;
}

/** Load an employee in the caller's organization or 404 (never leaks other tenants). */
export async function getOrgEmployee(db: Executor, ctx: Ctx, employeeId: string) {
  return first(
    await db
      .select()
      .from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.orgId, ctx.orgId)))
      .limit(1),
    "Employee"
  );
}

/** Latest assessed level per competency for one employee. */
export async function latestCompetencyLevels(db: Executor, orgId: string, employeeId: string) {
  const rows = await db
    .selectDistinctOn([competencyAssessments.competencyId], {
      id: competencyAssessments.id,
      competencyId: competencyAssessments.competencyId,
      level: competencyAssessments.level,
      source: competencyAssessments.source,
      assessedAt: competencyAssessments.assessedAt,
    })
    .from(competencyAssessments)
    .where(and(eq(competencyAssessments.orgId, orgId), eq(competencyAssessments.employeeId, employeeId)))
    .orderBy(competencyAssessments.competencyId, desc(competencyAssessments.assessedAt));
  return new Map(rows.map((r) => [r.competencyId, r]));
}

/** Required competencies of a position joined with an employee's latest levels. */
export async function positionFit(db: Executor, orgId: string, positionId: string, employeeId: string) {
  const reqs = await db
    .select({
      competencyId: positionCompetencies.competencyId,
      requiredLevel: positionCompetencies.requiredLevel,
      name: competencies.name,
      nameAr: competencies.nameAr,
      category: competencies.category,
    })
    .from(positionCompetencies)
    .innerJoin(competencies, eq(competencies.id, positionCompetencies.competencyId))
    .where(and(eq(positionCompetencies.orgId, orgId), eq(positionCompetencies.positionId, positionId)));
  const levels = await latestCompetencyLevels(db, orgId, employeeId);
  return reqs.map((r) => {
    const l = levels.get(r.competencyId);
    return { ...r, currentLevel: l?.level ?? null, assessmentId: l?.id ?? null, assessedAt: l?.assessedAt ?? null };
  });
}

export async function employeeNames(db: Executor, orgId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, { fullName: string; fullNameAr: string | null }>();
  const rows = await db
    .select({ id: employees.id, fullName: employees.fullName, fullNameAr: employees.fullNameAr })
    .from(employees)
    .where(and(eq(employees.orgId, orgId), inArray(employees.id, ids)));
  return new Map(rows.map((r) => [r.id, r]));
}

export async function positionOf(db: Executor, orgId: string, positionId: string) {
  return first(
    await db
      .select()
      .from(positions)
      .where(and(eq(positions.id, positionId), eq(positions.orgId, orgId)))
      .limit(1),
    "Position"
  );
}

