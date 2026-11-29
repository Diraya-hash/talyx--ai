// Learning and development rules: completion, effectiveness, and whether
// training is a suitable response to a gap. Pure functions.

import { LEARNABLE_CAUSES, type RootCause } from "./lna";
import { round2 } from "./performance";

export type ActivityLite = { id: string; required: boolean };

/** Progress through a program's activities; programs without required activities complete manually. */
export function completionState(activities: ActivityLite[], completedIds: string[]) {
  const done = new Set(completedIds);
  const required = activities.filter((a) => a.required);
  const requiredDone = required.filter((a) => done.has(a.id)).length;
  return {
    total: activities.length,
    completed: activities.filter((a) => done.has(a.id)).length,
    required: required.length,
    requiredDone,
    percent: activities.length ? Math.round((activities.filter((a) => done.has(a.id)).length / activities.length) * 100) : 0,
    complete: required.length > 0 && requiredDone === required.length,
  };
}

/**
 * Whether formal learning is an appropriate response to a gap, given its
 * documented root causes. With no causes documented the answer is "unknown"
 * (allowed, but flagged); with causes documented, at least one must be a
 * learnable cause (knowledge, skill or behaviour) at ≥ 30% confidence.
 */
export function trainingSuitability(causes: { category: RootCause; confidence: number }[]): "suitable" | "unknown" | "not_indicated" {
  const confirmed = causes.filter((c) => c.confidence >= 0.3);
  if (confirmed.length === 0) return "unknown";
  return confirmed.some((c) => LEARNABLE_CAUSES.has(c.category)) ? "suitable" : "not_indicated";
}

export type EnrollmentForEffectiveness = {
  status: string;
  baselineLevel: number | null;
  /** Latest assessed level of the program competency after completion, if any. */
  levelAfter: number | null;
  reaction: number | null; // level 1, 1–5
  preScore: number | null; // level 2
  postScore: number | null;
  behaviour: number | null; // level 3, 1–5
};

const mean = (xs: number[]) => (xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/**
 * Program effectiveness across enrollments. Each measure reports its own
 * sample size so a figure from two learners is not read like one from fifty.
 */
export function effectiveness(rows: EnrollmentForEffectiveness[]) {
  const decided = rows.filter((r) => r.status !== "enrolled" && r.status !== "in_progress");
  const completed = rows.filter((r) => r.status === "completed");
  const reactions = completed.map((r) => r.reaction).filter((x): x is number => x != null);
  const gains = completed.filter((r) => r.preScore != null && r.postScore != null).map((r) => r.postScore! - r.preScore!);
  const behaviours = completed.map((r) => r.behaviour).filter((x): x is number => x != null);
  const uplifts = completed.filter((r) => r.baselineLevel != null && r.levelAfter != null).map((r) => r.levelAfter! - r.baselineLevel!);
  return {
    enrolled: rows.length,
    completed: completed.length,
    completionRate: decided.length ? Math.round((completed.length / decided.length) * 100) : null,
    reaction: { mean: mean(reactions), n: reactions.length },
    learningGain: { mean: mean(gains), n: gains.length },
    behaviour: { mean: mean(behaviours), n: behaviours.length },
    competencyUplift: { mean: mean(uplifts), n: uplifts.length },
  };
}

/** Who may record which evaluation level. */
export function evaluationRole(level: number): "learner" | "hr" | "manager" {
  if (level === 1) return "learner";
  if (level === 3) return "manager";
  return "hr";
}
