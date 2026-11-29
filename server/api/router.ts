// Versioned JSON API: /api/v1/*. One explicit table maps method + path to a
// service function. Authentication, origin checking and error mapping happen
// here once; authorization and validation happen inside the services.

import type { DB } from "@/db/client";
import { resolveSession } from "../auth/session";
import type { Ctx } from "../context";
import { toErrorBody, unauthorized } from "../errors";
import * as orgSvc from "../services/org";
import * as perf from "../services/performance";
import * as lna from "../services/lna";
import * as talent from "../services/talent";
import * as succ from "../services/succession";
import * as idp from "../services/idp";
import * as intel from "../services/intelligence";
import * as cfg from "../services/config";
import * as usersSvc from "../services/users";
import * as learn from "../services/learning";
import * as tint from "../services/talent-intel";
import * as reports from "../services/reports";
import { askAssistantAudited } from "../ai/assistant";

type Handler = (db: DB, ctx: Ctx, params: Record<string, string>, body: unknown, query: URLSearchParams) => Promise<unknown>;
type Route = { method: "GET" | "POST" | "PATCH"; pattern: string; handler: Handler };

export const routes: Route[] = [
  // AI assistant (Priority 5)
  { method: "POST", pattern: "assistant/ask", handler: (db, c, _p, b) => askAssistantAudited(db, c, b) },

  // Reports (Priority 4)
  { method: "GET", pattern: "reports", handler: async (_db, c) => reports.reportCatalog(c) },
  { method: "GET", pattern: "reports/run", handler: (db, c, _p, _b, q) => reports.runReport(db, c, q.get("key") ?? "") },

  // Foundation
  { method: "GET", pattern: "employees", handler: (db, c) => orgSvc.listEmployees(db, c) },
  { method: "POST", pattern: "employees", handler: (db, c, _p, b) => orgSvc.createEmployee(db, c, b) },
  { method: "GET", pattern: "employees/:id", handler: (db, c, p) => orgSvc.getEmployee(db, c, p.id) },
  { method: "PATCH", pattern: "employees/:id/aspiration", handler: (db, c, p, b) => orgSvc.updateCareerAspiration(db, c, p.id, b) },
  { method: "GET", pattern: "employees/:id/competencies", handler: (db, c, p) => orgSvc.competencyHistory(db, c, p.id) },
  { method: "POST", pattern: "employees/:id/competencies", handler: (db, c, p, b) => orgSvc.recordCompetencyAssessment(db, c, p.id, b) },
  { method: "GET", pattern: "employees/:id/feedback", handler: (db, c, p) => perf.listFeedback(db, c, p.id) },
  { method: "GET", pattern: "employees/:id/recommendations", handler: (db, c, p) => intel.employeeRecommendations(db, c, p.id) },
  { method: "GET", pattern: "departments", handler: (db, c) => orgSvc.listDepartments(db, c) },
  { method: "POST", pattern: "departments", handler: (db, c, _p, b) => orgSvc.createDepartment(db, c, b) },
  { method: "GET", pattern: "positions", handler: (db, c) => orgSvc.listPositions(db, c) },
  { method: "POST", pattern: "positions", handler: (db, c, _p, b) => orgSvc.createPosition(db, c, b) },
  { method: "POST", pattern: "positions/:id/requirements", handler: (db, c, p, b) => orgSvc.setPositionRequirements(db, c, p.id, b) },
  { method: "GET", pattern: "competencies", handler: (db, c) => orgSvc.listCompetencies(db, c) },
  { method: "POST", pattern: "competencies", handler: (db, c, _p, b) => orgSvc.createCompetency(db, c, b) },
  { method: "GET", pattern: "audit", handler: (db, c, _p, _b, q) => orgSvc.listAudit(db, c, { entityType: q.get("entityType") ?? undefined, entityId: q.get("entityId") ?? undefined }) },

  // Configuration (Priority 1)
  { method: "GET", pattern: "config/categories", handler: (db, c) => cfg.listCategories(db, c) },
  { method: "POST", pattern: "config/categories", handler: (db, c, _p, b) => cfg.createCategory(db, c, b) },
  { method: "PATCH", pattern: "config/categories/:id", handler: (db, c, p, b) => cfg.updateCategory(db, c, p.id, b) },
  { method: "GET", pattern: "config/proficiency-levels", handler: (db, c) => cfg.listProficiencyLevels(db, c) },
  { method: "POST", pattern: "config/proficiency-levels", handler: (db, c, _p, b) => cfg.setProficiencyLevels(db, c, b) },
  { method: "PATCH", pattern: "competencies/:id", handler: (db, c, p, b) => cfg.updateCompetency(db, c, p.id, b) },
  { method: "GET", pattern: "config/rating-scales", handler: (db, c) => cfg.listRatingScales(db, c) },
  { method: "POST", pattern: "config/rating-scales", handler: (db, c, _p, b) => cfg.createRatingScale(db, c, b) },
  { method: "PATCH", pattern: "config/rating-scales/:id", handler: (db, c, p, b) => cfg.updateRatingScale(db, c, p.id, b) },
  { method: "PATCH", pattern: "cycles/:id", handler: (db, c, p, b) => cfg.updateCycle(db, c, p.id, b) },
  { method: "PATCH", pattern: "departments/:id", handler: (db, c, p, b) => cfg.updateDepartment(db, c, p.id, b) },
  { method: "PATCH", pattern: "positions/:id", handler: (db, c, p, b) => cfg.updatePosition(db, c, p.id, b) },
  { method: "PATCH", pattern: "employees/:id", handler: (db, c, p, b) => cfg.updateEmployee(db, c, p.id, b) },
  { method: "GET", pattern: "talent/frameworks", handler: (db, c) => cfg.listFrameworks(db, c) },

  // Users, accounts, organization (Priority 6)
  { method: "GET", pattern: "users", handler: (db, c) => usersSvc.listUsers(db, c) },
  { method: "POST", pattern: "users/invite", handler: (db, c, _p, b) => usersSvc.inviteUser(db, c, b) },
  { method: "PATCH", pattern: "users/:id", handler: (db, c, p, b) => usersSvc.updateMember(db, c, p.id, b) },
  { method: "POST", pattern: "users/:id/active", handler: (db, c, p, b) => usersSvc.setUserActive(db, c, p.id, b) },
  { method: "POST", pattern: "users/:id/reset-link", handler: (db, c, p) => usersSvc.issuePasswordReset(db, c, p.id) },
  { method: "POST", pattern: "users/:id/resend-invite", handler: (db, c, p) => usersSvc.resendInvite(db, c, p.id) },
  { method: "POST", pattern: "users/:id/revoke-sessions", handler: (db, c, p) => usersSvc.revokeUserSessions(db, c, p.id) },
  { method: "GET", pattern: "account", handler: (db, c) => usersSvc.myAccount(db, c) },
  { method: "PATCH", pattern: "account", handler: (db, c, _p, b) => usersSvc.updateMyProfile(db, c, b) },
  { method: "POST", pattern: "account/password", handler: (db, c, _p, b) => usersSvc.changeMyPassword(db, c, b) },
  { method: "POST", pattern: "account/sessions/:id/revoke", handler: (db, c, p) => usersSvc.revokeMySession(db, c, p.id) },
  { method: "GET", pattern: "organization", handler: (db, c) => usersSvc.getOrganization(db, c) },
  { method: "PATCH", pattern: "organization", handler: (db, c, _p, b) => usersSvc.updateOrganization(db, c, b) },

  // Performance
  { method: "GET", pattern: "cycles", handler: (db, c) => perf.listCycles(db, c) },
  { method: "POST", pattern: "cycles", handler: (db, c, _p, b) => perf.createCycle(db, c, b) },
  { method: "POST", pattern: "cycles/:id/advance", handler: (db, c, p) => perf.advanceCycle(db, c, p.id) },
  { method: "GET", pattern: "cycles/:id/goals", handler: (db, c, p) => perf.goalTree(db, c, p.id) },
  { method: "GET", pattern: "cycles/:id/reviews", handler: (db, c, p) => perf.listReviews(db, c, p.id) },
  { method: "GET", pattern: "cycles/:id/analytics", handler: (db, c, p) => perf.cycleAnalytics(db, c, p.id) },
  { method: "POST", pattern: "goals", handler: (db, c, _p, b) => perf.createGoal(db, c, b) },
  { method: "PATCH", pattern: "goals/:id", handler: (db, c, p, b) => perf.updateGoal(db, c, p.id, b) },
  { method: "POST", pattern: "kpis", handler: (db, c, _p, b) => perf.createKpi(db, c, b) },
  { method: "POST", pattern: "kpis/:id/measurements", handler: (db, c, p, b) => perf.recordMeasurement(db, c, p.id, b) },
  { method: "GET", pattern: "reviews/:id", handler: (db, c, p) => perf.getReview(db, c, p.id) },
  { method: "POST", pattern: "reviews/:id/self", handler: (db, c, p, b) => perf.submitSelfAssessment(db, c, p.id, b) },
  { method: "POST", pattern: "reviews/:id/manager", handler: (db, c, p, b) => perf.submitManagerAssessment(db, c, p.id, b) },
  { method: "POST", pattern: "reviews/:id/calibrate", handler: (db, c, p, b) => perf.calibrateReview(db, c, p.id, b) },
  { method: "POST", pattern: "reviews/:id/finalize", handler: (db, c, p) => perf.finalizeReview(db, c, p.id) },
  { method: "POST", pattern: "feedback", handler: (db, c, _p, b) => perf.giveFeedback(db, c, b) },
  { method: "GET", pattern: "improvement-plans", handler: (db, c, _p, _b, q) => perf.listImprovementPlans(db, c, q.get("employeeId") ?? undefined) },
  { method: "POST", pattern: "improvement-plans", handler: (db, c, _p, b) => perf.createImprovementPlan(db, c, b) },
  { method: "POST", pattern: "improvement-plans/:id/close", handler: (db, c, p, b) => perf.closeImprovementPlan(db, c, p.id, b) },

  // LNA
  { method: "GET", pattern: "lna", handler: (db, c) => lna.listAnalyses(db, c) },
  { method: "POST", pattern: "lna", handler: (db, c, _p, b) => lna.createAnalysis(db, c, b) },
  { method: "GET", pattern: "lna/priorities", handler: (db, c) => lna.learningPriorities(db, c) },
  { method: "GET", pattern: "lna/:id", handler: (db, c, p) => lna.getAnalysis(db, c, p.id) },
  { method: "POST", pattern: "lna/:id/generate", handler: (db, c, p) => lna.generateGaps(db, c, p.id) },
  { method: "POST", pattern: "lna/:id/gaps", handler: (db, c, p, b) => lna.addGap(db, c, p.id, b) },
  { method: "POST", pattern: "lna/:id/submit", handler: (db, c, p) => lna.submitAnalysis(db, c, p.id) },
  { method: "POST", pattern: "lna/:id/approve", handler: (db, c, p) => lna.approveAnalysis(db, c, p.id) },
  { method: "PATCH", pattern: "lna-gaps/:id", handler: (db, c, p, b) => lna.rateGap(db, c, p.id, b) },
  { method: "POST", pattern: "lna-gaps/:id/causes", handler: (db, c, p, b) => lna.addRootCause(db, c, p.id, b) },
  { method: "POST", pattern: "lna-gaps/:id/interventions", handler: (db, c, p, b) => lna.proposeIntervention(db, c, p.id, b) },
  { method: "POST", pattern: "interventions/:id/decide", handler: (db, c, p, b) => lna.decideIntervention(db, c, p.id, b) },
  { method: "POST", pattern: "interventions/:id/to-idp", handler: (db, c, p, b) => lna.carryInterventionToIdp(db, c, p.id, b) },
  { method: "GET", pattern: "learning-programs", handler: (db, c) => lna.listLearningPrograms(db, c) },

  // Talent
  { method: "GET", pattern: "talent/grid", handler: (db, c) => talent.talentGrid(db, c) },
  { method: "POST", pattern: "talent/frameworks", handler: (db, c, _p, b) => talent.publishFramework(db, c, b) },
  { method: "POST", pattern: "talent/assessments", handler: (db, c, _p, b) => talent.submitTalentAssessment(db, c, b) },
  { method: "POST", pattern: "talent/assessments/:id/decide", handler: (db, c, p, b) => talent.decideTalentAssessment(db, c, p.id, b) },
  { method: "GET", pattern: "talent/employees/:id/history", handler: (db, c, p) => talent.talentHistory(db, c, p.id) },
  { method: "GET", pattern: "talent/pools", handler: (db, c) => talent.listPools(db, c) },
  { method: "POST", pattern: "talent/pools", handler: (db, c, _p, b) => talent.createPool(db, c, b) },
  { method: "POST", pattern: "talent/pools/:id/nominate", handler: (db, c, p, b) => talent.nominateToPool(db, c, p.id, b) },
  { method: "POST", pattern: "talent/pool-members/:id/decide", handler: (db, c, p, b) => talent.decidePoolMember(db, c, p.id, b) },

  { method: "PATCH", pattern: "talent/pools/:id", handler: (db, c, p, b) => talent.updatePool(db, c, p.id, b) },
  { method: "GET", pattern: "talent/sessions", handler: (db, c) => tint.listReviewSessions(db, c) },
  { method: "POST", pattern: "talent/sessions", handler: (db, c, _p, b) => tint.createReviewSession(db, c, b) },
  { method: "POST", pattern: "talent/sessions/:id/advance", handler: (db, c, p, b) => tint.advanceReviewSession(db, c, p.id, b) },
  { method: "GET", pattern: "talent/segmentation", handler: (db, c) => tint.talentSegmentation(db, c) },
  { method: "GET", pattern: "talent/critical", handler: (db, c) => tint.criticalTalent(db, c) },
  { method: "GET", pattern: "talent/pipeline", handler: async (db, c) => ({ pools: await tint.poolPipeline(db, c), positions: await tint.positionPipeline(db, c) }) },
  { method: "GET", pattern: "career-paths", handler: (db, c) => tint.listCareerPaths(db, c) },
  { method: "POST", pattern: "career-paths", handler: (db, c, _p, b) => tint.createCareerPath(db, c, b) },
  { method: "POST", pattern: "career-paths/:id/delete", handler: (db, c, p) => tint.deleteCareerPath(db, c, p.id) },
  { method: "GET", pattern: "employees/:id/career-options", handler: (db, c, p) => tint.careerOptions(db, c, p.id) },
  { method: "GET", pattern: "moves", handler: (db, c, _p, _b, q) => tint.listMoves(db, c, q.get("employeeId") ?? undefined) },
  { method: "POST", pattern: "moves", handler: (db, c, _p, b) => tint.recordMove(db, c, b) },
  { method: "GET", pattern: "talent/mobility", handler: (db, c) => tint.mobilityAnalytics(db, c) },

  // Succession
  { method: "GET", pattern: "succession", handler: (db, c) => succ.successionOverview(db, c) },
  { method: "GET", pattern: "succession/readiness-levels", handler: (db, c) => succ.listReadinessLevels(db, c) },
  { method: "POST", pattern: "succession/readiness-levels", handler: (db, c, _p, b) => succ.configureReadiness(db, c, b) },
  { method: "POST", pattern: "positions/:id/criticality", handler: (db, c, p, b) => succ.assessCriticality(db, c, p.id, b) },
  { method: "POST", pattern: "succession/plans", handler: (db, c, _p, b) => succ.createPlan(db, c, b) },
  { method: "POST", pattern: "succession/plans/:id/nominate", handler: (db, c, p, b) => succ.nominateSuccessor(db, c, p.id, b) },
  { method: "POST", pattern: "succession/plans/:id/emergency", handler: (db, c, p, b) => succ.setEmergencySuccessor(db, c, p.id, b) },
  { method: "GET", pattern: "succession/nominations/:id", handler: (db, c, p) => succ.nominationDetail(db, c, p.id) },
  { method: "POST", pattern: "succession/nominations/:id/decide", handler: (db, c, p, b) => succ.decideNomination(db, c, p.id, b) },
  { method: "POST", pattern: "succession/nominations/:id/readiness", handler: (db, c, p, b) => succ.reassessReadiness(db, c, p.id, b) },

  // Learning & development (Priority 3)
  { method: "GET", pattern: "learning/programs", handler: (db, c) => learn.listPrograms(db, c) },
  { method: "POST", pattern: "learning/programs", handler: (db, c, _p, b) => learn.createProgram(db, c, b) },
  { method: "PATCH", pattern: "learning/programs/:id", handler: (db, c, p, b) => learn.updateProgram(db, c, p.id, b) },
  { method: "POST", pattern: "learning/programs/:id/activities", handler: (db, c, p, b) => learn.addActivity(db, c, p.id, b) },
  { method: "GET", pattern: "learning/programs/:id/effectiveness", handler: (db, c, p) => learn.programEffectiveness(db, c, p.id) },
  { method: "GET", pattern: "learning/paths", handler: (db, c) => learn.listPaths(db, c) },
  { method: "POST", pattern: "learning/paths", handler: (db, c, _p, b) => learn.createPath(db, c, b) },
  { method: "POST", pattern: "learning/paths/:id/enroll", handler: (db, c, p, b) => learn.enrollPath(db, c, p.id, b) },
  { method: "GET", pattern: "learning/enrollments", handler: (db, c, _p, _b, q) => learn.listEnrollments(db, c, q.get("employeeId") ?? undefined) },
  { method: "POST", pattern: "learning/enrollments", handler: (db, c, _p, b) => learn.enroll(db, c, b) },
  { method: "POST", pattern: "learning/enrollments/:id/activities", handler: (db, c, p, b) => learn.completeActivity(db, c, p.id, b) },
  { method: "POST", pattern: "learning/enrollments/:id/complete", handler: (db, c, p, b) => learn.completeEnrollment(db, c, p.id, b) },
  { method: "POST", pattern: "learning/enrollments/:id/withdraw", handler: (db, c, p, b) => learn.withdrawEnrollment(db, c, p.id, b) },
  { method: "POST", pattern: "learning/enrollments/:id/evaluations", handler: (db, c, p, b) => learn.evaluate(db, c, p.id, b) },
  { method: "GET", pattern: "learning/analytics", handler: (db, c) => learn.learningAnalytics(db, c) },
  { method: "GET", pattern: "employees/:id/learning-recommendations", handler: (db, c, p) => learn.recommendLearning(db, c, p.id) },

  // IDP
  { method: "GET", pattern: "employees/:id/idps", handler: (db, c, p) => idp.listIdps(db, c, p.id) },
  { method: "POST", pattern: "idps", handler: (db, c, _p, b) => idp.createIdp(db, c, b) },
  { method: "GET", pattern: "idps/:id", handler: (db, c, p) => idp.getIdp(db, c, p.id) },
  { method: "GET", pattern: "idps/:id/proposals", handler: (db, c, p) => idp.proposeObjectives(db, c, p.id) },
  { method: "POST", pattern: "idps/:id/objectives", handler: (db, c, p, b) => idp.addObjective(db, c, p.id, b) },
  { method: "POST", pattern: "idps/:id/actions", handler: (db, c, p, b) => idp.addAction(db, c, p.id, b) },
  { method: "POST", pattern: "idps/:id/milestones", handler: (db, c, p, b) => idp.addMilestone(db, c, p.id, b) },
  { method: "POST", pattern: "idps/:id/submit", handler: (db, c, p) => idp.submitIdp(db, c, p.id) },
  { method: "POST", pattern: "idps/:id/approve", handler: (db, c, p) => idp.approveIdp(db, c, p.id) },
  { method: "POST", pattern: "idps/:id/return", handler: (db, c, p, b) => idp.returnIdp(db, c, p.id, b) },
  { method: "POST", pattern: "idps/:id/evaluate", handler: (db, c, p, b) => idp.evaluateIdp(db, c, p.id, b) },
  { method: "POST", pattern: "idps/:id/feedback", handler: (db, c, p, b) => idp.addIdpFeedback(db, c, p.id, b) },
  { method: "PATCH", pattern: "actions/:id", handler: (db, c, p, b) => idp.updateAction(db, c, p.id, b) },
  { method: "POST", pattern: "milestones/:id/achieve", handler: (db, c, p) => idp.achieveMilestone(db, c, p.id) },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Match a path (segments after /api/v1/) against the table. Static segments win over params. */
export function matchRoute(method: string, segments: string[]) {
  let best: { route: Route; params: Record<string, string>; score: number } | null = null;
  for (const route of routes) {
    if (route.method !== method) continue;
    const parts = route.pattern.split("/");
    if (parts.length !== segments.length) continue;
    const params: Record<string, string> = {};
    let score = 0;
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(":")) {
        if (!UUID.test(segments[i])) {
          ok = false;
          break;
        }
        params[parts[i].slice(1)] = segments[i];
      } else if (parts[i] === segments[i]) score++;
      else {
        ok = false;
        break;
      }
    }
    if (ok && (!best || score > best.score)) best = { route, params, score };
  }
  return best;
}

/** Reject state-changing requests whose Origin does not match the host (CSRF defence). */
export function sameOrigin(req: Request): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function dispatch(db: DB, req: Request, segments: string[], token: string | undefined): Promise<Response> {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  try {
    if (!sameOrigin(req)) return json(403, { error: "forbidden", message: "Cross-origin request." });
    const match = matchRoute(req.method, segments);
    if (!match) return json(404, { error: "not_found", message: "Unknown endpoint." });
    const ctx = await resolveSession(db, token);
    if (!ctx) throw unauthorized();
    let body: unknown = undefined;
    if (req.method !== "GET") {
      const text = await req.text();
      if (text.length > 256 * 1024) return json(413, { error: "too_large", message: "Request body too large." });
      body = text ? JSON.parse(text) : {};
    }
    const result = await match.route.handler(db, ctx, match.params, body, new URL(req.url).searchParams);
    return json(200, result ?? { ok: true });
  } catch (err) {
    if (err instanceof SyntaxError) return json(400, { error: "bad_json", message: "Request body is not valid JSON." });
    const { status, body } = toErrorBody(err);
    return json(status, body);
  }
}
