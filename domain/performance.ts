// Performance management rules. Pure functions: no I/O, fully unit-tested.

export type ReviewStatus =
  | "not_started"
  | "self_submitted"
  | "manager_submitted"
  | "calibrated"
  | "finalized";

export type CycleStatus = "draft" | "goal_setting" | "in_review" | "calibration" | "closed";

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "DomainError";
  }
}

/** Allowed cycle transitions: strictly forward, one step at a time. */
const CYCLE_ORDER: CycleStatus[] = ["draft", "goal_setting", "in_review", "calibration", "closed"];

export function assertCycleTransition(from: CycleStatus, to: CycleStatus): void {
  const i = CYCLE_ORDER.indexOf(from);
  if (CYCLE_ORDER[i + 1] !== to) {
    throw new DomainError("invalid_transition", `A review cycle cannot move from ${from} to ${to}.`);
  }
}

export function nextCycleStatus(from: CycleStatus): CycleStatus | null {
  return CYCLE_ORDER[CYCLE_ORDER.indexOf(from) + 1] ?? null;
}

/** Individual goal weights must total 100% before the employee's goal set is valid. */
export function validateGoalWeights(weights: number[]): { total: number; valid: boolean } {
  const total = Math.round(weights.reduce((s, w) => s + w, 0) * 100) / 100;
  return { total, valid: Math.abs(total - 100) < 0.01 };
}

export type KpiDirection = "higher_is_better" | "lower_is_better";

/**
 * Achievement of a KPI as a percentage of target (uncapped, never negative).
 * For lower-is-better KPIs, progress is measured from baseline toward target
 * when a baseline exists; otherwise target / actual.
 */
export function kpiAchievement(input: {
  actual: number;
  target: number;
  baseline?: number | null;
  direction: KpiDirection;
}): number {
  const { actual, target, baseline, direction } = input;
  if (direction === "higher_is_better") {
    if (baseline != null && target !== baseline) {
      return Math.max(0, ((actual - baseline) / (target - baseline)) * 100);
    }
    return target === 0 ? 0 : Math.max(0, (actual / target) * 100);
  }
  if (baseline != null && baseline !== target) {
    return Math.max(0, ((baseline - actual) / (baseline - target)) * 100);
  }
  return actual === 0 ? 100 : Math.max(0, (target / actual) * 100);
}

export type RatedGoal = { goalId: string; weight: number; rating: number };
export type RatedCompetency = { competencyId: string; rating: number };

/**
 * Overall rating = goalsWeight × weighted goal score + (1 − goalsWeight) × mean competency score.
 * When one side has no ratings, the other side carries the full weight.
 */
export function overallRating(input: {
  goals: RatedGoal[];
  competencies: RatedCompetency[];
  goalsWeight: number;
  scaleMax: number;
}): { goalScore: number | null; competencyScore: number | null; overall: number } {
  const { goals, competencies, goalsWeight, scaleMax } = input;
  for (const r of [...goals.map((g) => g.rating), ...competencies.map((c) => c.rating)]) {
    if (r < 1 || r > scaleMax) {
      throw new DomainError("rating_out_of_range", `Ratings must be between 1 and ${scaleMax}.`);
    }
  }
  const totalWeight = goals.reduce((s, g) => s + g.weight, 0);
  const goalScore =
    goals.length === 0
      ? null
      : totalWeight > 0
        ? goals.reduce((s, g) => s + g.rating * g.weight, 0) / totalWeight
        : goals.reduce((s, g) => s + g.rating, 0) / goals.length;
  const competencyScore =
    competencies.length === 0 ? null : competencies.reduce((s, c) => s + c.rating, 0) / competencies.length;

  if (goalScore == null && competencyScore == null) {
    throw new DomainError("no_ratings", "At least one goal or competency rating is required.");
  }
  const overall =
    goalScore == null
      ? competencyScore!
      : competencyScore == null
        ? goalScore
        : goalsWeight * goalScore + (1 - goalsWeight) * competencyScore;
  return { goalScore, competencyScore, overall: round2(overall) };
}

/** Review workflow: which step may follow which, and who performs it. */
export function assertReviewStep(
  status: ReviewStatus,
  step: "self_submit" | "manager_submit" | "calibrate" | "finalize",
  cycleStatus: CycleStatus
): void {
  const fail = (msg: string) => {
    throw new DomainError("invalid_review_step", msg);
  };
  switch (step) {
    case "self_submit":
      if (cycleStatus !== "in_review") fail("Self-assessments can only be submitted while the cycle is in review.");
      if (status !== "not_started") fail("The self-assessment has already been submitted.");
      return;
    case "manager_submit":
      if (cycleStatus !== "in_review") fail("Manager assessments can only be submitted while the cycle is in review.");
      if (status !== "self_submitted") fail("The employee must submit a self-assessment before the manager assessment.");
      return;
    case "calibrate":
      if (cycleStatus !== "calibration") fail("Ratings can only be calibrated during the calibration stage.");
      if (status !== "manager_submitted" && status !== "calibrated") fail("Only manager-assessed reviews can be calibrated.");
      return;
    case "finalize":
      if (cycleStatus !== "calibration" && cycleStatus !== "closed") fail("Reviews are finalized at or after calibration.");
      if (status !== "manager_submitted" && status !== "calibrated") fail("The manager assessment must be submitted first.");
      return;
  }
}

/** A calibration change must stay on the scale and always carries a reason. */
export function validateCalibration(input: { toRating: number; reason: string; scaleMax: number }): void {
  if (input.toRating < 1 || input.toRating > input.scaleMax) {
    throw new DomainError("rating_out_of_range", `Calibrated rating must be between 1 and ${input.scaleMax}.`);
  }
  if (input.reason.trim().length < 10) {
    throw new DomainError("reason_required", "A calibration change needs a documented reason (at least 10 characters).");
  }
}

/** Distribution of final ratings rounded to the nearest whole point, for calibration analytics. */
export function ratingDistribution(ratings: number[], scaleMax: number): { rating: number; count: number; share: number }[] {
  const counts = Array.from({ length: scaleMax }, () => 0);
  for (const r of ratings) counts[Math.min(scaleMax, Math.max(1, Math.round(r))) - 1]++;
  return counts.map((count, i) => ({
    rating: i + 1,
    count,
    share: ratings.length ? round2(count / ratings.length) : 0,
  }));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
