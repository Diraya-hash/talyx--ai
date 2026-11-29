// Intelligence layer: builds an employee snapshot from all five domains and
// runs the explainable rule engine over it. Read-only.

import { and, desc, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/db/client";
import {
  developmentActions,
  idpObjectives,
  idps,
  improvementPlans,
  lnaGaps,
  lnaRootCauses,
  reviewCycles,
  talentAssessments,
  talentPoolMembers,
  talentPools,
} from "@/db/schema";
import { analyzeEmployee, type EmployeeSnapshot } from "@/domain/intelligence";
import type { ActionStatus } from "@/domain/idp";
import type { RootCause } from "@/domain/lna";
import type { Ctx } from "../context";
import { assertEmployeeAccess, can, isOrgWide, requirePermission } from "../rbac";
import { latestFinalizedReview } from "./performance";
import { getOrgEmployee, positionFit, todayISO } from "./shared";
import { employeeNominations } from "./succession";

export async function employeeSnapshot(db: Executor, ctx: Ctx, employeeId: string): Promise<EmployeeSnapshot> {
  requirePermission(ctx, "insights.view");
  await assertEmployeeAccess(db, ctx, employeeId);
  const emp = await getOrgEmployee(db, ctx, employeeId);
  // Talent and succession data are confidential: only HR and the line manager (not the subject) see them.
  const sensitive = employeeId !== ctx.employeeId && (isOrgWide(ctx) || ctx.role === "manager");

  const review = await latestFinalizedReview(db, ctx.orgId, employeeId);
  const fit = emp.positionId ? await positionFit(db, ctx.orgId, emp.positionId, employeeId) : [];

  const [ta] = sensitive
    ? await db
        .select({ id: talentAssessments.id, status: talentAssessments.status, box: talentAssessments.box, createdAt: talentAssessments.createdAt, cycleName: reviewCycles.name })
        .from(talentAssessments)
        .leftJoin(reviewCycles, eq(reviewCycles.id, talentAssessments.cycleId))
        .where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.employeeId, employeeId), inArray(talentAssessments.status, ["approved", "submitted"])))
        .orderBy(desc(talentAssessments.createdAt))
        .limit(1)
    : [];

  const pools = sensitive ? await db.select().from(talentPools).where(eq(talentPools.orgId, ctx.orgId)) : [];
  const memberships = sensitive
    ? await db
        .select({ poolId: talentPoolMembers.poolId })
        .from(talentPoolMembers)
        .where(and(eq(talentPoolMembers.employeeId, employeeId), inArray(talentPoolMembers.status, ["nominated", "approved"])))
    : [];

  const noms = sensitive && (can(ctx, "succession.view") || ctx.role === "manager") ? await employeeNominations(db, ctx.orgId, employeeId) : [];

  const [idp] = await db
    .select()
    .from(idps)
    .where(and(eq(idps.orgId, ctx.orgId), eq(idps.employeeId, employeeId), inArray(idps.status, ["draft", "submitted", "active"])))
    .orderBy(desc(idps.createdAt))
    .limit(1);
  const objectives = idp ? await db.select().from(idpObjectives).where(eq(idpObjectives.idpId, idp.id)) : [];
  const actions = idp ? await db.select().from(developmentActions).where(eq(developmentActions.idpId, idp.id)) : [];

  const [pip] = sensitive
    ? await db
        .select({ id: improvementPlans.id })
        .from(improvementPlans)
        .where(and(eq(improvementPlans.employeeId, employeeId), inArray(improvementPlans.status, ["draft", "active"])))
        .limit(1)
    : [];

  const gaps = await db.select().from(lnaGaps).where(and(eq(lnaGaps.orgId, ctx.orgId), eq(lnaGaps.employeeId, employeeId)));
  const causes = gaps.length ? await db.select().from(lnaRootCauses).where(inArray(lnaRootCauses.gapId, gaps.map((g) => g.id))) : [];

  return {
    employeeId,
    scaleMax: review?.scaleMax ?? 5,
    latestReview: review ? { id: review.id, rating: review.finalRating!, finalized: true, cycleName: review.cycleName } : null,
    competencyGaps: fit
      .filter((f) => f.currentLevel != null && f.currentLevel < f.requiredLevel)
      .map((f) => ({ competencyId: f.competencyId, competencyName: f.name, category: f.category, required: f.requiredLevel, current: f.currentLevel!, assessmentId: f.assessmentId! })),
    latestTalentAssessment: ta ? { id: ta.id, status: ta.status, box: ta.box, createdAt: ta.createdAt.toISOString(), cycleName: ta.cycleName } : null,
    poolIds: memberships.map((m) => m.poolId),
    eligiblePools: pools.map((p) => ({ id: p.id, name: p.name, eligibleBoxes: p.eligibleBoxes })),
    nominations: noms.map((n) => ({
      id: n.id,
      status: n.status,
      positionTitle: n.positionTitle,
      readinessLabel: n.readinessLabel,
      gaps: n.gaps.map((g) => ({ competencyId: g.competencyId, competencyName: g.name, required: g.requiredLevel, current: g.currentLevel })),
    })),
    activeIdp: idp
      ? {
          id: idp.id,
          objectiveCompetencyIds: objectives.map((o) => o.competencyId).filter((x): x is string => !!x),
          actions: actions.map((a) => ({ id: a.id, title: a.title, status: a.status as ActionStatus, dueDate: a.dueDate })),
        }
      : null,
    hasOpenImprovementPlan: !!pip,
    lnaGaps: gaps.map((g) => ({
      id: g.id,
      competencyId: g.competencyId,
      description: g.description,
      causes: causes.filter((c) => c.gapId === g.id).map((c) => ({ category: c.category as RootCause, confidence: c.confidence })),
    })),
    today: todayISO(),
  };
}

export async function employeeRecommendations(db: Executor, ctx: Ctx, employeeId: string) {
  const snapshot = await employeeSnapshot(db, ctx, employeeId);
  return { snapshot, recommendations: analyzeEmployee(snapshot) };
}

