import { and, desc, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/db/client";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import {
  competencies,
  competencyAssessments,
  departments,
  developmentActions,
  employees,
  goals,
  idps,
  kpis,
  learningPaths,
  learningPrograms,
  lnaGaps,
  performanceReviews,
  positionCompetencies,
  positions,
  reviewCycles,
  successorNominations,
  talentAssessments,
} from "@/db/schema";
import type { Ctx } from "../context";
import { AppError, notFound } from "../errors";

// ---------------------------------------------------------------------------
// Tenant ownership of referenced records
// ---------------------------------------------------------------------------

/**
 * Every table a client-supplied id may point at. Each has `id` and `org_id`.
 * Ownership is checked against the caller's organization from the session,
 * never from the request body.
 */
const REF_TABLES = {
  department: departments,
  position: positions,
  employee: employees,
  competency: competencies,
  cycle: reviewCycles,
  learningPath: learningPaths,
  learningProgram: learningPrograms,
  kpi: kpis,
  goal: goals,
  idp: idps,
  lnaGap: lnaGaps,
  performanceReview: performanceReviews,
  competencyAssessment: competencyAssessments,
  talentAssessment: talentAssessments,
  successorNomination: successorNominations,
  developmentAction: developmentActions,
} satisfies Record<string, PgTable & { id: PgColumn; orgId: PgColumn }>;

export type RefKind = keyof typeof REF_TABLES;
type RefValue = string | null | undefined | readonly (string | null | undefined)[];

/**
 * The single error for a reference that is missing OR belongs to another
 * organization. Identical in both cases so a caller cannot probe for the
 * existence of foreign records.
 */
export const invalidReference = () => new AppError(422, "invalid_reference", "A referenced record does not exist.");

/**
 * Assert every supplied id exists in the caller's organization. Null and
 * undefined values are skipped (an omitted optional reference is fine).
 * Throws `invalidReference()` otherwise.
 */
export async function assertRefs(db: Executor, ctx: Ctx, refs: Partial<Record<RefKind, RefValue>>): Promise<void> {
  for (const [kind, value] of Object.entries(refs) as [RefKind, RefValue][]) {
    const ids = [...new Set((Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === "string"))];
    if (ids.length === 0) continue;
    const table = REF_TABLES[kind];
    const rows = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.orgId, ctx.orgId), inArray(table.id, ids)));
    if (rows.length !== ids.length) throw invalidReference();
  }
}

/** Which table a polymorphic `source_ref` points at, per source kind. */
const IDP_SOURCE_REF: Record<string, RefKind | null> = {
  performance: "performanceReview",
  competency_gap: "competencyAssessment",
  skill_gap: "competencyAssessment",
  talent_assessment: "talentAssessment",
  succession: "successorNomination",
  lna: "lnaGap",
  career_aspiration: null,
  manual: null,
};
const ENROLLMENT_SOURCE_REF: Record<string, RefKind | null> = {
  lna: "lnaGap",
  idp: "developmentAction",
  succession: "successorNomination",
  performance: "performanceReview",
  manager: null,
  self: null,
};

/**
 * Validate a polymorphic source reference. A source kind with no backing
 * table accepts no reference; any other must resolve inside the caller's org.
 */
export async function assertSourceRef(
  db: Executor,
  ctx: Ctx,
  family: "idp" | "enrollment",
  source: string,
  sourceRef: string | null | undefined
): Promise<void> {
  if (!sourceRef) return;
  const kind = (family === "idp" ? IDP_SOURCE_REF : ENROLLMENT_SOURCE_REF)[source];
  if (!kind) throw invalidReference();
  await assertRefs(db, ctx, { [kind]: sourceRef });
}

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

