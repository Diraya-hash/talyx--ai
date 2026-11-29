import { describe, expect, it } from "vitest";
import {
  assertCycleTransition,
  assertReviewStep,
  DomainError,
  kpiAchievement,
  overallRating,
  ratingDistribution,
  validateCalibration,
  validateGoalWeights,
} from "@/domain/performance";
import { competencyGaps, consolidateGaps, priorityBand, priorityScore, suggestInterventions } from "@/domain/lna";
import { assertPoolEligibility, band, nineBox, placeOnGrid, potentialScore, validateFramework } from "@/domain/talent";
import { coverage, criticalityScore, vacancyRisk } from "@/domain/succession";
import { assertCompletion, assertSubmittable, developmentMix, planProgress, validateAction } from "@/domain/idp";

describe("performance rules", () => {
  it("advances cycles one stage at a time, forward only", () => {
    expect(() => assertCycleTransition("draft", "goal_setting")).not.toThrow();
    expect(() => assertCycleTransition("draft", "in_review")).toThrow(DomainError);
    expect(() => assertCycleTransition("closed", "draft")).toThrow(DomainError);
  });

  it("validates goal weights total 100", () => {
    expect(validateGoalWeights([60, 40])).toEqual({ total: 100, valid: true });
    expect(validateGoalWeights([60, 30]).valid).toBe(false);
  });

  it("computes KPI achievement for both directions, with and without baseline", () => {
    expect(kpiAchievement({ actual: 440, target: 440, baseline: 400, direction: "higher_is_better" })).toBe(100);
    expect(kpiAchievement({ actual: 420, target: 440, baseline: 400, direction: "higher_is_better" })).toBe(50);
    expect(kpiAchievement({ actual: 90, target: 100, direction: "higher_is_better" })).toBe(90);
    expect(kpiAchievement({ actual: 8, target: 5, baseline: 11, direction: "lower_is_better" })).toBe(50);
    expect(kpiAchievement({ actual: 10, target: 5, direction: "lower_is_better" })).toBe(50);
    expect(kpiAchievement({ actual: 350, target: 440, baseline: 400, direction: "higher_is_better" })).toBe(0);
  });

  it("weights goals and competencies into the overall rating", () => {
    const r = overallRating({
      goals: [
        { goalId: "a", weight: 60, rating: 5 },
        { goalId: "b", weight: 40, rating: 4 },
      ],
      competencies: [{ competencyId: "x", rating: 2 }, { competencyId: "y", rating: 5 }],
      goalsWeight: 0.6,
      scaleMax: 5,
    });
    expect(r.goalScore).toBeCloseTo(4.6);
    expect(r.competencyScore).toBe(3.5);
    expect(r.overall).toBe(4.16);
  });

  it("lets one side carry the full weight when the other is empty, and rejects out-of-scale ratings", () => {
    expect(overallRating({ goals: [], competencies: [{ competencyId: "x", rating: 3 }], goalsWeight: 0.6, scaleMax: 5 }).overall).toBe(3);
    expect(() => overallRating({ goals: [{ goalId: "a", weight: 100, rating: 6 }], competencies: [], goalsWeight: 0.6, scaleMax: 5 })).toThrow(/between 1 and 5/);
    expect(() => overallRating({ goals: [], competencies: [], goalsWeight: 0.6, scaleMax: 5 })).toThrow(DomainError);
  });

  it("enforces the review workflow order", () => {
    expect(() => assertReviewStep("not_started", "manager_submit", "in_review")).toThrow(/self-assessment/);
    expect(() => assertReviewStep("not_started", "self_submit", "goal_setting")).toThrow(/in review/);
    expect(() => assertReviewStep("manager_submitted", "calibrate", "in_review")).toThrow(/calibration/);
    expect(() => assertReviewStep("manager_submitted", "calibrate", "calibration")).not.toThrow();
    expect(() => assertReviewStep("calibrated", "finalize", "calibration")).not.toThrow();
  });

  it("requires a documented reason for calibration", () => {
    expect(() => validateCalibration({ toRating: 4, reason: "short", scaleMax: 5 })).toThrow(/reason/);
    expect(() => validateCalibration({ toRating: 6, reason: "A long enough reason", scaleMax: 5 })).toThrow();
    expect(() => validateCalibration({ toRating: 4, reason: "Panel agreed on evidence", scaleMax: 5 })).not.toThrow();
  });

  it("builds a rating distribution", () => {
    const d = ratingDistribution([4.2, 3.6, 4.6, 2.1], 5);
    expect(d.map((x) => x.count)).toEqual([0, 1, 0, 2, 1]);
  });
});

describe("LNA rules", () => {
  it("separates gaps from unassessed competencies instead of guessing", () => {
    const r = competencyGaps([
      { competencyId: "a", requiredLevel: 4, currentLevel: 2 },
      { competencyId: "b", requiredLevel: 3, currentLevel: 3 },
      { competencyId: "c", requiredLevel: 4, currentLevel: null },
    ]);
    expect(r.gaps.map((g) => [g.competencyId, g.gap])).toEqual([["a", 2]]);
    expect(r.unassessed).toEqual(["c"]);
  });

  it("scores priority from severity, impact, urgency and reach", () => {
    const one = priorityScore({ currentLevel: 2, requiredLevel: 5, businessImpact: 5, urgency: 4, affectedHeadcount: 1 });
    const many = priorityScore({ currentLevel: 2, requiredLevel: 5, businessImpact: 5, urgency: 4, affectedHeadcount: 50 });
    expect(many).toBeGreaterThan(one);
    expect(priorityBand(priorityScore({ currentLevel: 1, requiredLevel: 5, businessImpact: 5, urgency: 5, affectedHeadcount: 100 }))).toBe("critical");
    expect(() => priorityScore({ businessImpact: 0, urgency: 3, affectedHeadcount: 1 })).toThrow();
  });

  it("does not prescribe training for process, technology or organizational barriers", () => {
    const r = suggestInterventions([
      { category: "process", confidence: 0.8 },
      { category: "technology", confidence: 0.5 },
    ]);
    expect(r.trainingAppropriate).toBe(false);
    expect(r.suggestions.map((s) => s.type)).toEqual(["process_improvement", "technology_enablement"]);
    expect(r.dominantBarrier).toBe("process");
  });

  it("ignores unconfirmed causes and favours experiential methods for skill gaps", () => {
    const r = suggestInterventions([
      { category: "skill", confidence: 0.7 },
      { category: "knowledge", confidence: 0.2 },
    ]);
    expect(r.suggestions.map((s) => s.type)).toEqual(["stretch_assignment", "coaching"]);
    expect(r.trainingAppropriate).toBe(false);
  });

  it("consolidates gaps by competency", () => {
    const c = consolidateGaps([
      { competencyId: "a", priorityScore: 30, affectedHeadcount: 1 },
      { competencyId: "a", priorityScore: 10, affectedHeadcount: 2 },
      { competencyId: "b", priorityScore: 40, affectedHeadcount: 1 },
    ]);
    expect(c[0]).toMatchObject({ competencyId: "b", gapCount: 1 });
    expect(c[1]).toMatchObject({ competencyId: "a", gapCount: 2, headcount: 3, maxPriority: 30, meanPriority: 20 });
  });
});

describe("talent rules", () => {
  const framework = {
    performanceMediumMin: 3,
    performanceHighMin: 4,
    potentialMediumMin: 3,
    potentialHighMin: 4,
    potentialCriteria: [
      { key: "agility", label: "Agility", weight: 0.5 },
      { key: "drive", label: "Drive", weight: 0.5 },
    ],
  };

  it("validates configurable frameworks", () => {
    expect(() => validateFramework(framework, 5)).not.toThrow();
    expect(() => validateFramework({ ...framework, potentialCriteria: [{ key: "a", label: "A", weight: 0.7 }] }, 5)).toThrow(/sum to 1/);
    expect(() => validateFramework({ ...framework, performanceHighMin: 2 }, 5)).toThrow(/thresholds/);
  });

  it("requires every potential criterion to be rated: no defaults", () => {
    expect(() => potentialScore(framework.potentialCriteria, { agility: 4 })).toThrow(/not been rated/);
    expect(potentialScore(framework.potentialCriteria, { agility: 4, drive: 5 })).toBe(4.5);
  });

  it("places employees on the 9-box from configured thresholds", () => {
    expect(band(4.2, 3, 4)).toBe(3);
    expect(band(3, 3, 4)).toBe(2);
    expect(nineBox(3, 3)).toBe(9);
    expect(nineBox(1, 3)).toBe(7);
    expect(placeOnGrid(framework, 4.2, { agility: 4, drive: 5 })).toMatchObject({ box: 9, performanceBand: 3, potentialBand: 3 });
    expect(placeOnGrid({ ...framework, performanceHighMin: 4.5 }, 4.2, { agility: 4, drive: 5 }).box).toBe(8);
  });

  it("guards pool nominations behind approved assessments, eligible boxes and justification", () => {
    const base = { assessmentStatus: "approved", box: 9, eligibleBoxes: [8, 9], justification: "Documented in the FY talent review." };
    expect(() => assertPoolEligibility(base)).not.toThrow();
    expect(() => assertPoolEligibility({ ...base, assessmentStatus: "submitted" })).toThrow(/approved/);
    expect(() => assertPoolEligibility({ ...base, box: 5 })).toThrow(/not eligible/);
    expect(() => assertPoolEligibility({ ...base, justification: "ok" })).toThrow(/justification/);
  });
});

describe("succession rules", () => {
  const levels = [
    { id: "now", code: "ready_now", sortOrder: 0, countsAsReadyNow: true, countsAsCoverage: true },
    { id: "1-2", code: "ready_1_2", sortOrder: 1, countsAsReadyNow: false, countsAsCoverage: true },
    { id: "nr", code: "not_ready", sortOrder: 3, countsAsReadyNow: false, countsAsCoverage: false },
  ];

  it("scores criticality and flags critical positions", () => {
    expect(criticalityScore({ strategicImpact: 5, talentScarcity: 4, vacancyRisk: 3, timeToFill: 4 })).toEqual({ score: 4.2, isCritical: true });
    expect(criticalityScore({ strategicImpact: 2, talentScarcity: 2, vacancyRisk: 2, timeToFill: 2 }).isCritical).toBe(false);
    expect(() => criticalityScore({ strategicImpact: 6, talentScarcity: 2, vacancyRisk: 2, timeToFill: 2 })).toThrow();
  });

  it("counts only approved nominations as coverage", () => {
    const c = coverage(
      [
        { status: "approved", readinessLevelId: "now" },
        { status: "nominated", readinessLevelId: "now" },
        { status: "approved", readinessLevelId: "1-2" },
        { status: "approved", readinessLevelId: "nr" },
      ],
      levels
    );
    expect(c).toEqual({ readyNow: 1, pipeline: 2, pending: 1, approved: 3 });
  });

  it("classifies vacancy risk with reasons", () => {
    expect(vacancyRisk({ isCritical: true, readyNow: 0, pipeline: 1, hasEmergencyCover: false }).level).toBe("critical");
    expect(vacancyRisk({ isCritical: true, readyNow: 0, pipeline: 1, hasEmergencyCover: true }).level).toBe("high");
    expect(vacancyRisk({ isCritical: true, readyNow: 1, pipeline: 1, hasEmergencyCover: true }).level).toBe("medium");
    expect(vacancyRisk({ isCritical: true, readyNow: 2, pipeline: 2, hasEmergencyCover: true }).level).toBe("low");
    const r = vacancyRisk({ isCritical: true, readyNow: 2, pipeline: 2, hasEmergencyCover: true, incumbentFlightRisk: "high" });
    expect(r.level).toBe("medium");
    expect(r.reasons).toContain("incumbent_flight_risk");
  });
});

describe("IDP rules", () => {
  it("classifies actions against 70-20-10 and flags imbalance", () => {
    const m = developmentMix(["formal_learning", "formal_learning", "coaching"]);
    expect(m.mix).toEqual({ experience: 0, exposure: 0.33, education: 0.67 });
    expect(m.balanced).toBe(false);
    expect(developmentMix(["stretch_assignment", "on_the_job_project", "job_rotation", "coaching", "formal_learning"]).balanced).toBe(true);
  });

  it("requires measurable criteria, valid dates, and evidence for completion", () => {
    const a = { title: "Lead the site", description: "Six months", successCriteria: "80% of escalations resolved", startDate: "2026-01-01", dueDate: "2026-06-30" };
    expect(() => validateAction(a)).not.toThrow();
    expect(() => validateAction({ ...a, dueDate: "2025-12-31" })).toThrow(/due date/);
    expect(() => validateAction({ ...a, successCriteria: "done" })).toThrow(/success criteria/);
    expect(() => assertCompletion("completed", "")).toThrow(/evidence/);
    expect(() => assertCompletion("completed", "Certificate and manager sign-off")).not.toThrow();
    expect(() => assertCompletion("in_progress", null)).not.toThrow();
  });

  it("computes plan progress and submission readiness", () => {
    expect(planProgress([{ status: "completed", progress: 10 }, { status: "in_progress", progress: 50 }, { status: "cancelled", progress: 0 }])).toBe(75);
    expect(() => assertSubmittable([{ id: "o1", actionCount: 1 }, { id: "o2", actionCount: 0 }])).toThrow(/no development actions/);
    expect(() => assertSubmittable([])).toThrow();
  });
});

import { assertPotentialEvidence, boxMovement, criticality, poolPipelineRisk, segmentOf } from "@/domain/talent";

describe("talent intelligence rules", () => {
  it("requires evidence for every criterion", () => {
    const c = [{ key: "a", label: "Agility", weight: 1 }];
    expect(() => assertPotentialEvidence(c, {})).toThrow(/Agility/);
    expect(() => assertPotentialEvidence(c, { a: "Led the new site launch alone." })).not.toThrow();
  });

  it("segments and tracks movement", () => {
    expect([9, 8, 6, 5, 1].map(segmentOf)).toEqual(["top_talent", "high_potential", "high_performer", "core", "at_risk"]);
    expect(boxMovement(null, 5)).toBe("new");
    expect(boxMovement(5, 9)).toBe("up");
    expect(boxMovement(9, 6)).toBe("down");
    expect(boxMovement(5, 5)).toBe("same");
  });

  it("classifies critical talent and pool risk", () => {
    expect(criticality({ impactOfLoss: "high", flightRisk: "high" })).toEqual({ critical: true, retentionRisk: "high" });
    expect(criticality({ impactOfLoss: "medium", flightRisk: "high" }).critical).toBe(false);
    expect(poolPipelineRisk([]).score).toBe(100);
    expect(poolPipelineRisk([{ flightRisk: "low", approvedNominations: 1, readyNowNominations: 1 }]).score).toBe(0);
    expect(poolPipelineRisk([{ flightRisk: "high", approvedNominations: 0, readyNowNominations: 0 }]).score).toBe(100);
  });
});
