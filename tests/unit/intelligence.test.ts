import { describe, expect, it } from "vitest";
import { analyzeEmployee, type EmployeeSnapshot } from "@/domain/intelligence";

const base: EmployeeSnapshot = {
  employeeId: "e1",
  scaleMax: 5,
  latestReview: { id: "rev1", rating: 4.4, finalized: true, cycleName: "FY2025" },
  competencyGaps: [
    { competencyId: "lead", competencyName: "People Leadership", category: "leadership", required: 4, current: 2, assessmentId: "ca1" },
  ],
  latestTalentAssessment: null,
  poolIds: [],
  eligiblePools: [{ id: "pool1", name: "Future Leaders", eligibleBoxes: [8, 9] }],
  nominations: [],
  activeIdp: null,
  hasOpenImprovementPlan: false,
  lnaGaps: [],
  today: "2026-11-29",
};

describe("intelligence engine", () => {
  it("handles the brief's reference case: strong performer with a leadership gap", () => {
    const recs = analyzeEmployee(base);
    const types = recs.map((r) => r.type);
    expect(types).toContain("create_idp");
    expect(types).toContain("add_idp_objective");
    expect(types).toContain("assess_potential");
    const obj = recs.find((r) => r.type === "add_idp_objective")!;
    expect(obj.severity).toBe("high");
    expect(obj.params.profile).toBe("high_performer");
    // Default methods for a leadership gap are experiential, not a course.
    expect(obj.suggestedMethods).toEqual(["stretch_assignment", "coaching", "mentoring"]);
    // Every recommendation is traceable to source records.
    expect(obj.evidence.map((e) => e.id)).toEqual(expect.arrayContaining(["ca1", "rev1"]));
    // No talent-pool suggestion without an approved assessment.
    expect(types).not.toContain("consider_talent_pool");
  });

  it("suggests a pool only from an approved assessment in an eligible box, and flags it for approval", () => {
    const submitted = analyzeEmployee({ ...base, latestTalentAssessment: { id: "ta1", status: "submitted", box: 9, createdAt: "" } });
    expect(submitted.some((r) => r.type === "consider_talent_pool")).toBe(false);
    const approved = analyzeEmployee({ ...base, latestTalentAssessment: { id: "ta1", status: "approved", box: 9, createdAt: "" } });
    const pool = approved.find((r) => r.type === "consider_talent_pool")!;
    expect(pool.requiresApproval).toBe(true);
    expect(pool.evidence[0]).toMatchObject({ kind: "talent_assessment", id: "ta1" });
    const ineligible = analyzeEmployee({ ...base, latestTalentAssessment: { id: "ta1", status: "approved", box: 5, createdAt: "" } });
    expect(ineligible.some((r) => r.type === "consider_talent_pool")).toBe(false);
  });

  it("stops recommending objectives the IDP already covers", () => {
    const recs = analyzeEmployee({ ...base, activeIdp: { id: "idp1", objectiveCompetencyIds: ["lead"], actions: [] } });
    expect(recs.some((r) => r.type === "add_idp_objective" || r.type === "create_idp")).toBe(false);
  });

  it("follows the documented root cause when an LNA exists", () => {
    const recs = analyzeEmployee({
      ...base,
      lnaGaps: [{ id: "g1", competencyId: "lead", description: "Leadership gap", causes: [{ category: "behavioral", confidence: 0.8 }] }],
    });
    const obj = recs.find((r) => r.type === "add_idp_objective")!;
    expect(obj.suggestedMethods).toEqual(["coaching", "mentoring"]);
    expect(obj.evidence.some((e) => e.kind === "lna_gap")).toBe(true);
  });

  it("routes environmental barriers away from training", () => {
    const recs = analyzeEmployee({
      ...base,
      competencyGaps: [],
      lnaGaps: [{ id: "g2", competencyId: null, description: "Hand-over errors", causes: [{ category: "process", confidence: 0.7 }] }],
    });
    const esc = recs.find((r) => r.type === "escalate_barrier")!;
    expect(esc.suggestedMethods).toEqual(["process_improvement"]);
  });

  it("surfaces successor gaps that the IDP does not cover", () => {
    const recs = analyzeEmployee({
      ...base,
      competencyGaps: [],
      activeIdp: { id: "idp1", objectiveCompetencyIds: ["lead"], actions: [] },
      nominations: [
        {
          id: "n1",
          status: "approved",
          positionTitle: "VP Operations",
          readinessLabel: "Ready in 1–2 years",
          gaps: [
            { competencyId: "lead", competencyName: "People Leadership", required: 5, current: 2 },
            { competencyId: "strat", competencyName: "Strategic Thinking", required: 4, current: 3 },
          ],
        },
      ],
    });
    const s = recs.find((r) => r.type === "succession_gap")!;
    expect(s.params.competencies).toBe("Strategic Thinking");
  });

  it("recommends an improvement plan only for a finalized low rating without one", () => {
    const low = { ...base, latestReview: { id: "r", rating: 2, finalized: true, cycleName: "FY" }, competencyGaps: [] };
    expect(analyzeEmployee(low).find((r) => r.type === "consider_improvement_plan")?.requiresApproval).toBe(true);
    expect(analyzeEmployee({ ...low, hasOpenImprovementPlan: true }).some((r) => r.type === "consider_improvement_plan")).toBe(false);
  });

  it("flags overdue actions with evidence", () => {
    const recs = analyzeEmployee({
      ...base,
      competencyGaps: [],
      activeIdp: { id: "i", objectiveCompetencyIds: [], actions: [{ id: "a1", title: "Rotation", status: "in_progress", dueDate: "2026-06-30" }] },
    });
    const o = recs.find((r) => r.type === "follow_up_overdue")!;
    expect(o.evidence[0]).toMatchObject({ kind: "development_action", id: "a1" });
  });
});
