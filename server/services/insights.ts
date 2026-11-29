// Cross-module analytics for the dashboard. Every number is computed from
// records the caller is allowed to see.

import { and, desc, eq, ne } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { lnaAnalyses, reviewCycles, successorNominations, talentAssessments, talentPoolMembers } from "@/db/schema";
import type { Ctx } from "../context";
import { can, isOrgWide, visibleEmployeeIds } from "../rbac";
import { idpOverview } from "./idp";
import { learningPriorities } from "./lna";
import { listEmployees } from "./org";
import { listReviews } from "./performance";
import { successionOverview } from "./succession";

export async function orgOverview(db: Executor, ctx: Ctx) {
  const people = await listEmployees(db, ctx);
  const [cycle] = await db
    .select()
    .from(reviewCycles)
    .where(and(eq(reviewCycles.orgId, ctx.orgId), ne(reviewCycles.status, "draft")))
    .orderBy(desc(reviewCycles.periodStart))
    .limit(1);
  const reviews = cycle ? await listReviews(db, ctx, cycle.id) : [];
  const visible = await visibleEmployeeIds(db, ctx);
  const plans = await idpOverview(db, ctx, visible);
  const active = plans.filter((p) => p.status === "active");

  let pending = 0;
  if (isOrgWide(ctx)) {
    const count = async (q: Promise<unknown[]>) => (await q).length;
    pending += await count(db.select({ id: talentAssessments.id }).from(talentAssessments).where(and(eq(talentAssessments.orgId, ctx.orgId), eq(talentAssessments.status, "submitted"))));
    pending += await count(db.select({ id: talentPoolMembers.id }).from(talentPoolMembers).where(and(eq(talentPoolMembers.orgId, ctx.orgId), eq(talentPoolMembers.status, "nominated"))));
    pending += await count(db.select({ id: successorNominations.id }).from(successorNominations).where(and(eq(successorNominations.orgId, ctx.orgId), eq(successorNominations.status, "nominated"))));
    pending += await count(db.select({ id: lnaAnalyses.id }).from(lnaAnalyses).where(and(eq(lnaAnalyses.orgId, ctx.orgId), eq(lnaAnalyses.status, "in_review"))));
  }
  if (can(ctx, "idp.approve")) {
    pending += plans.filter((p) => p.status === "submitted" && p.employeeId !== ctx.employeeId).length;
  }

  const succession = can(ctx, "succession.view") ? await successionOverview(db, ctx) : null;
  return {
    headcount: people.filter((p) => p.status === "active").length,
    cycle: cycle ? { id: cycle.id, name: cycle.name, status: cycle.status } : null,
    reviews: { total: reviews.length, finalized: reviews.filter((r) => r.status === "finalized").length },
    plans: { active: active.length, overdue: plans.reduce((s, p) => s + p.overdueCount, 0) },
    pending,
    succession: succession
      ? {
          ...succession.summary,
          atRiskRoles: succession.positions
            .filter((p) => p.criticality?.isCritical && (p.risk.level === "critical" || p.risk.level === "high"))
            .map((p) => ({ id: p.position.id, title: p.position.title, titleAr: p.position.titleAr, level: p.risk.level, reasons: p.risk.reasons })),
        }
      : null,
    priorities: can(ctx, "lna.manage_org") ? (await learningPriorities(db, ctx)).slice(0, 5) : null,
  };
}

