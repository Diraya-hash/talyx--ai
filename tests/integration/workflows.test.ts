// End-to-end business workflows and permission rules against a real Postgres.
// The demo seed itself runs every workflow through the services; these tests
// assert the resulting state and exercise the guardrails directly.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { DomainError } from "@/domain/performance";
import * as orgSvc from "@/server/services/org";
import * as perf from "@/server/services/performance";
import * as lna from "@/server/services/lna";
import * as talent from "@/server/services/talent";
import * as succ from "@/server/services/succession";
import * as idp from "@/server/services/idp";
import { employeeRecommendations } from "@/server/services/intelligence";
import { orgOverview } from "@/server/services/insights";
import { as, EMAIL, employeeByNo, setupDb, teardownDb } from "../setup-db";

let db: DB;
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof AppError) return e.status;
    if (e instanceof DomainError) return 422;
    if ((e as { name?: string }).name === "ZodError") return 422;
    throw e;
  }
};

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("seeded demo tenant", () => {
  it("ran the full FY2025 cycle through to closed with finalized reviews", async () => {
    const hr = await as(db, EMAIL.hr);
    const cycles = await perf.listCycles(db, hr);
    const fy25 = cycles.find((c) => c.name.startsWith("FY2025"))!;
    expect(fy25.status).toBe("closed");
    const reviews = await perf.listReviews(db, hr, fy25.id);
    expect(reviews.length).toBe(14);
    expect(reviews.every((r) => r.status === "finalized" && r.finalRating != null)).toBe(true);
  });

  it("records manager competency ratings as dated assessments shared with LNA", async () => {
    const khalid = await employeeByNo(db, "E003");
    const rows = await db.select().from(s.competencyAssessments).where(and(eq(s.competencyAssessments.employeeId, khalid.id), eq(s.competencyAssessments.source, "review")));
    expect(rows.length).toBeGreaterThan(0);
  });

  it("keeps calibration traceable: adjustment row plus audit entry with reason", async () => {
    const adj = await db.select().from(s.calibrationAdjustments);
    expect(adj.length).toBe(2);
    const audits = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "review.calibrate"));
    expect(audits.length).toBe(2);
    expect(audits.every((a) => (a.reason ?? "").length >= 10)).toBe(true);
  });

  it("writes an audit entry for business events", async () => {
    const actions = new Set((await db.select({ a: s.auditLogs.action }).from(s.auditLogs)).map((r) => r.a));
    for (const a of ["cycle.advance", "review.self_submit", "review.manager_submit", "review.finalize", "talent.assess", "talent.assessment.approved", "pool.nominate", "succession.nominate", "lna.intervention.to_idp", "idp.active", "pip.create", "feedback.give"]) {
      expect(actions, a).toContain(a);
    }
  });
});

describe("performance workflow and permissions", () => {
  it("hides the manager's ratings from the employee until finalized", async () => {
    const khalidCtx = await as(db, EMAIL.opsmgr);
    const hr = await as(db, EMAIL.hr);
    const fy26 = (await perf.listCycles(db, hr)).find((c) => c.name.startsWith("FY2026"))!;
    const reviews = await perf.listReviews(db, khalidCtx, fy26.id);
    const own = reviews.find((r) => r.employeeId === khalidCtx.employeeId)!;
    const layla = await as(db, EMAIL.vpops);
    const review = await perf.getReview(db, layla, own.id);
    expect(review.permissions.canManagerAssess).toBe(true);
    const goalRatings = review.goals.map((g) => ({ goalId: g.id, rating: 4 }));
    const competencyRatings = review.competencies.map((c) => ({ competencyId: c.id, rating: 3 }));
    const res = await perf.submitManagerAssessment(db, layla, own.id, { goalRatings, competencyRatings, comment: "Mid-cycle" });
    expect(res.overall).toBeCloseTo(0.6 * 4 + 0.4 * 3);
    const asSubject = await perf.getReview(db, khalidCtx, own.id);
    expect(asSubject.review.calculatedRating).toBeNull();
    expect(asSubject.ratings.every((r) => r.rater === "self")).toBe(true);
  });

  it("blocks self-rating as manager, employees calibrating, and skipping the self-assessment", async () => {
    const hr = await as(db, EMAIL.hr);
    const fy26 = (await perf.listCycles(db, hr)).find((c) => c.name.startsWith("FY2026"))!;
    const reviews = await perf.listReviews(db, hr, fy26.id);
    const reem = await as(db, EMAIL.sup1);
    const reemReview = reviews.find((r) => r.employeeId === reem.employeeId)!;
    const khalid = await as(db, EMAIL.opsmgr);
    // Reem has not self-assessed, so her manager cannot assess yet.
    expect(await status(perf.submitManagerAssessment(db, khalid, reemReview.id, { goalRatings: [], competencyRatings: [{ competencyId: (await orgSvc.listCompetencies(db, hr))[0].id, rating: 3 }] }))).toBe(422);
    expect(await status(perf.calibrateReview(db, reem, reemReview.id, { sessionName: "x", toRating: 5, reason: "I deserve it, truly" }))).toBe(403);
    expect(await status(perf.submitSelfAssessment(db, khalid, reemReview.id, { goalRatings: [], competencyRatings: [] }))).toBe(403);
  });

  it("enforces goal alignment rules", async () => {
    const hr = await as(db, EMAIL.hr);
    const fy26 = (await perf.listCycles(db, hr)).find((c) => c.name.startsWith("FY2026"))!;
    const dept = (await orgSvc.listDepartments(db, hr))[0];
    expect(await status(perf.createGoal(db, hr, { cycleId: fy26.id, level: "department", departmentId: dept.id, title: "Unaligned goal" }))).toBe(422);
    const reem = await as(db, EMAIL.sup1);
    expect(await status(perf.createGoal(db, reem, { cycleId: fy26.id, level: "organization", title: "Org goal by employee" }))).toBe(403);
  });

  it("calculates KPI achievement from recorded actuals", async () => {
    const hr = await as(db, EMAIL.hr);
    const fy25 = (await perf.listCycles(db, hr)).find((c) => c.name.startsWith("FY2025"))!;
    const tree = await perf.goalTree(db, hr, fy25.id);
    const kpi = tree.flatMap((g) => g.kpis).find((k) => k.name === "Orders per shift")!;
    expect(kpi.latestActual).toBe(452);
    expect(kpi.achievement).toBe(130); // (452-400)/(440-400)
  });

  it("limits feedback visibility: manager-only notes are hidden from the recipient", async () => {
    const khalid = await as(db, EMAIL.opsmgr);
    const layla = await as(db, EMAIL.vpops);
    const mine = await perf.listFeedback(db, khalid, khalid.employeeId!);
    const managerView = await perf.listFeedback(db, layla, khalid.employeeId!);
    expect(mine.some((f) => f.visibility === "manager_only")).toBe(false);
    expect(managerView.some((f) => f.visibility === "manager_only")).toBe(true);
  });
});

describe("LNA guardrails and LNA → IDP link", () => {
  it("derived the individual leadership gap from assessment data with evidence", async () => {
    const hr = await as(db, EMAIL.hr);
    const list = await lna.listAnalyses(db, hr);
    const ind = list.find((a) => a.scope === "individual")!;
    const detail = await lna.getAnalysis(db, hr, ind.id);
    const lead = detail.gaps.find((g) => g.competencyName === "People Leadership")!;
    expect(lead.evidence[0].kind).toBe("competency_assessment");
    expect(lead.currentLevel).toBe(2);
    expect(lead.requiredLevel).toBe(4);
    expect(lead.interventions.filter((i) => i.devActionId).length).toBe(3);
  });

  it("requires a root cause before any intervention, and refuses training for process-only causes", async () => {
    const hr = await as(db, EMAIL.hr);
    const dept = (await orgSvc.listDepartments(db, hr)).find((d) => d.name === "Technology")!;
    const a = await lna.createAnalysis(db, hr, { scope: "departmental", title: "Technology test LNA", departmentId: dept.id });
    const gap = await lna.addGap(db, hr, a.id, { gapType: "future_capability", description: "Cloud cost management capability", businessImpact: 3, urgency: 3, evidenceNote: "Technology strategy 2027" });
    expect(await status(lna.proposeIntervention(db, hr, gap.id, { type: "formal_learning", rationale: "Train everyone on FinOps" }))).toBe(422);
    await lna.addRootCause(db, hr, gap.id, { category: "process", confidence: 0.8, evidence: "No tagging or cost-allocation process exists." });
    expect(await status(lna.proposeIntervention(db, hr, gap.id, { type: "formal_learning", rationale: "Train everyone on FinOps" }))).toBe(422);
    expect(await status(lna.proposeIntervention(db, hr, gap.id, { type: "process_improvement", rationale: "Introduce a tagging and allocation process." }))).toBe(200);
  });

  it("does not let the analysis author approve it", async () => {
    const hr = await as(db, EMAIL.hr);
    const ops = (await lna.listAnalyses(db, hr)).find((a) => a.title.startsWith("Operations"))!;
    expect(ops.status).toBe("in_review");
    expect(await status(lna.approveAnalysis(db, hr, ops.id))).toBe(403);
  });
});

describe("talent and succession decisions", () => {
  it("places only approved assessments on the grid and keeps pending ones in a queue", async () => {
    const hr = await as(db, EMAIL.hr);
    const grid = await talent.talentGrid(db, hr);
    expect(grid.placements.every((p) => p.status === "approved")).toBe(true);
    expect(grid.pending.length).toBe(1);
    const khalid = grid.placements.find((p) => p.fullName === "Khalid Mansour")!;
    expect(khalid.box).toBe(9);
    expect(khalid.performanceRating).toBe(4.2);
  });

  it("enforces separation of duties and scope on talent decisions", async () => {
    const hr = await as(db, EMAIL.hr);
    const layla = await as(db, EMAIL.vpops);
    const grid = await talent.talentGrid(db, hr);
    // Manager cannot decide; HR cannot decide what HR assessed.
    expect(await status(talent.decideTalentAssessment(db, layla, grid.pending[0].id, { decision: "approved", note: "Looks right" }))).toBe(403);
    const reem = await employeeByNo(db, "E004");
    const own = await talent.submitTalentAssessment(db, hr, {
      employeeId: reem.id,
      criteriaRatings: { learning_agility: 3, drive: 3, adaptability: 3, enterprise_view: 3 },
      criteriaEvidence: Object.fromEntries(["learning_agility", "drive", "adaptability", "enterprise_view"].map((k) => [k, `Observed during the 2026 rotation (${k}).`])),
      flightRisk: "low",
      impactOfLoss: "low",
      rationale: "HR-led reassessment after the supervisor rotation programme.",
    });
    expect(await status(talent.decideTalentAssessment(db, hr, own.id, { decision: "approved", note: "Self approval attempt" }))).toBe(403);
    // A manager cannot assess someone outside their reporting line.
    const englead = await employeeByNo(db, "E008");
    expect(await status(talent.submitTalentAssessment(db, layla, { employeeId: englead.id, criteriaRatings: { learning_agility: 3, drive: 3, adaptability: 3, enterprise_view: 3 }, flightRisk: "low", impactOfLoss: "low", rationale: "Outside reporting line attempt for testing." }))).toBe(403);
    // Employees never see talent data.
    const reemCtx = await as(db, EMAIL.sup1);
    expect(await status(talent.talentGrid(db, reemCtx))).toBe(403);
  });

  it("supports many successors per position and many positions per employee, with coverage", async () => {
    const hr = await as(db, EMAIL.hr);
    const overview = await succ.successionOverview(db, hr);
    const vp = overview.positions.find((p) => p.position.title === "VP Operations")!;
    expect(vp.successors.length).toBe(2);
    const hala = await employeeByNo(db, "E009");
    const noms = await succ.nominationsForEmployee(db, hr, hala.id);
    expect(noms.map((n) => n.positionTitle).sort()).toEqual(["Chief Technology Officer", "VP Operations"]);
    const cfo = overview.positions.find((p) => p.position.title === "Chief Financial Officer")!;
    expect(cfo.coverage.readyNow).toBe(1);
    expect(overview.summary.criticalPositions).toBe(5);
    const nom = await succ.nominationDetail(db, hr, vp.successors[0].id);
    expect(nom.history.length).toBeGreaterThanOrEqual(1);
  });

  it("keeps succession data away from managers and employees", async () => {
    const layla = await as(db, EMAIL.vpops);
    expect(await status(succ.successionOverview(db, layla))).toBe(403);
  });
});

describe("IDP workflow", () => {
  it("built Khalid's IDP from LNA and succession inputs with a balanced mix", async () => {
    const khalid = await as(db, EMAIL.opsmgr);
    const [plan] = await idp.listIdps(db, khalid, khalid.employeeId!);
    expect(plan.status).toBe("active");
    const full = await idp.getIdp(db, khalid, plan.id);
    const sources = full.objectives.map((o) => o.source);
    expect(sources).toEqual(expect.arrayContaining(["lna", "succession"]));
    expect(full.mix.mix.experience).toBeGreaterThan(full.mix.mix.education);
    expect(full.permissions.canApprove).toBe(false);
  });

  it("requires completion evidence and blocks self-approval", async () => {
    const reem = await as(db, EMAIL.sup1);
    const created = await idp.createIdp(db, reem, { employeeId: reem.employeeId!, title: "Reem 2027" });
    const comp = (await orgSvc.listCompetencies(db, reem)).find((c) => c.code === "PROC")!;
    const obj = await idp.addObjective(db, reem, created.id, { title: "Process excellence to 4", competencyId: comp.id, source: "competency_gap", currentLevel: 3, targetLevel: 4 });
    const action = await idp.addAction(db, reem, created.id, {
      objectiveId: obj.id,
      title: "Lead the hand-over redesign",
      description: "Own the Site 2 shift hand-over redesign.",
      method: "on_the_job_project",
      startDate: "2026-12-01",
      dueDate: "2027-03-31",
      successCriteria: "Hand-over errors down 50% for 8 weeks.",
    });
    expect(await status(idp.updateAction(db, reem, action.id, { status: "completed" }))).toBe(422);
    await idp.submitIdp(db, reem, created.id);
    expect(await status(idp.approveIdp(db, reem, created.id))).toBe(403);
    const khalid = await as(db, EMAIL.opsmgr);
    expect(await status(idp.approveIdp(db, khalid, created.id))).toBe(200);
  });

  it("proposes objectives from current-position gaps without duplicating covered ones", async () => {
    const layla = await as(db, EMAIL.vpops);
    const khalid = await employeeByNo(db, "E003");
    const [plan] = await idp.listIdps(db, layla, khalid.id);
    const proposals = await idp.proposeObjectives(db, layla, plan.id);
    const full = await idp.getIdp(db, layla, plan.id);
    const covered = new Set(full.objectives.map((o) => o.competencyId));
    expect(proposals.every((p) => !p.competencyId || !covered.has(p.competencyId))).toBe(true);
  });
});

describe("intelligence and analytics", () => {
  it("explains recommendations for the reference employee, hiding sensitive data from the subject", async () => {
    const hr = await as(db, EMAIL.hr);
    const khalid = await as(db, EMAIL.opsmgr);
    const asHr = await employeeRecommendations(db, hr, khalid.employeeId!);
    expect(asHr.recommendations.some((r) => r.type === "succession_gap")).toBe(true);
    expect(asHr.recommendations.every((r) => r.type === "follow_up_overdue" || r.evidence.length > 0)).toBe(true);
    const asSelf = await employeeRecommendations(db, khalid, khalid.employeeId!);
    expect(asSelf.recommendations.some((r) => ["succession_gap", "consider_talent_pool", "consider_improvement_plan"].includes(r.type))).toBe(false);
  });

  it("computes the dashboard from scoped records", async () => {
    const hr = await as(db, EMAIL.hr);
    const reem = await as(db, EMAIL.sup1);
    const o = await orgOverview(db, hr);
    expect(o.headcount).toBe(14);
    expect(o.succession?.criticalPositions).toBe(5);
    const mine = await orgOverview(db, reem);
    expect(mine.headcount).toBe(1);
    expect(mine.succession).toBeNull();
  });
});
