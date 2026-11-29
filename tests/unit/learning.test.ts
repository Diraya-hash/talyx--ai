import { describe, expect, it } from "vitest";
import { completionState, effectiveness, evaluationRole, trainingSuitability } from "@/domain/learning";

describe("learning rules", () => {
  it("completes only when every required activity is done", () => {
    const acts = [
      { id: "a", required: true },
      { id: "b", required: true },
      { id: "c", required: false },
    ];
    expect(completionState(acts, ["a"]).complete).toBe(false);
    expect(completionState(acts, ["a", "b"])).toMatchObject({ complete: true, percent: 67, requiredDone: 2 });
    expect(completionState([], []).complete).toBe(false);
  });

  it("judges whether training suits a gap from its documented causes", () => {
    expect(trainingSuitability([])).toBe("unknown");
    expect(trainingSuitability([{ category: "process", confidence: 0.8 }])).toBe("not_indicated");
    expect(trainingSuitability([{ category: "process", confidence: 0.8 }, { category: "skill", confidence: 0.4 }])).toBe("suitable");
    expect(trainingSuitability([{ category: "skill", confidence: 0.1 }])).toBe("unknown");
  });

  it("reports effectiveness with sample sizes", () => {
    const r = effectiveness([
      { status: "completed", baselineLevel: 2, levelAfter: 3, reaction: 4, preScore: 50, postScore: 80, behaviour: 4 },
      { status: "completed", baselineLevel: 2, levelAfter: null, reaction: 5, preScore: null, postScore: null, behaviour: null },
      { status: "withdrawn", baselineLevel: null, levelAfter: null, reaction: null, preScore: null, postScore: null, behaviour: null },
      { status: "in_progress", baselineLevel: 3, levelAfter: null, reaction: null, preScore: null, postScore: null, behaviour: null },
    ]);
    expect(r.completionRate).toBe(67);
    expect(r.reaction).toEqual({ mean: 4.5, n: 2 });
    expect(r.learningGain).toEqual({ mean: 30, n: 1 });
    expect(r.competencyUplift).toEqual({ mean: 1, n: 1 });
  });

  it("assigns evaluation levels to the right evaluator", () => {
    expect([1, 2, 3, 4].map(evaluationRole)).toEqual(["learner", "hr", "manager", "hr"]);
  });
});
