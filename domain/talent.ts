// Talent rules: configurable 9-box placement from documented inputs.
//
// Box numbering: box = (potentialBand − 1) × 3 + performanceBand
//   7 | 8 | 9      potential high
//   4 | 5 | 6      potential medium
//   1 | 2 | 3      potential low
//   low med high   ← performance

import { DomainError, round2 } from "./performance";

export type PotentialCriterion = { key: string; label: string; labelAr?: string; weight: number };

export type TalentFramework = {
  performanceMediumMin: number;
  performanceHighMin: number;
  potentialMediumMin: number;
  potentialHighMin: number;
  potentialCriteria: PotentialCriterion[];
};

export function validateFramework(f: TalentFramework, scaleMax: number): void {
  if (f.potentialCriteria.length === 0) {
    throw new DomainError("invalid_framework", "At least one potential criterion is required.");
  }
  const keys = new Set(f.potentialCriteria.map((c) => c.key));
  if (keys.size !== f.potentialCriteria.length) throw new DomainError("invalid_framework", "Criterion keys must be unique.");
  const sum = f.potentialCriteria.reduce((s, c) => s + c.weight, 0);
  if (Math.abs(sum - 1) > 0.001) throw new DomainError("invalid_framework", "Potential criterion weights must sum to 1.");
  if (!(f.performanceMediumMin < f.performanceHighMin && f.performanceHighMin <= scaleMax)) {
    throw new DomainError("invalid_framework", "Performance thresholds must increase and stay on the rating scale.");
  }
  if (!(f.potentialMediumMin < f.potentialHighMin && f.potentialHighMin <= 5)) {
    throw new DomainError("invalid_framework", "Potential thresholds must increase and stay within 1–5.");
  }
}

/** Weighted potential score. Every criterion must be rated 1–5: no defaults. */
export function potentialScore(criteria: PotentialCriterion[], ratings: Record<string, number>): number {
  let total = 0;
  for (const c of criteria) {
    const r = ratings[c.key];
    if (r == null) throw new DomainError("missing_criterion", `Potential criterion "${c.label}" has not been rated.`);
    if (r < 1 || r > 5) throw new DomainError("rating_out_of_range", `Criterion "${c.label}" must be rated 1–5.`);
    total += r * c.weight;
  }
  return round2(total);
}

export function band(value: number, mediumMin: number, highMin: number): 1 | 2 | 3 {
  if (value >= highMin) return 3;
  if (value >= mediumMin) return 2;
  return 1;
}

export function nineBox(performanceBand: number, potentialBand: number): number {
  return (potentialBand - 1) * 3 + performanceBand;
}

export function placeOnGrid(
  framework: TalentFramework,
  performanceRating: number,
  criteriaRatings: Record<string, number>
): { potentialScore: number; performanceBand: 1 | 2 | 3; potentialBand: 1 | 2 | 3; box: number } {
  const ps = potentialScore(framework.potentialCriteria, criteriaRatings);
  const performanceBand = band(performanceRating, framework.performanceMediumMin, framework.performanceHighMin);
  const potentialBand = band(ps, framework.potentialMediumMin, framework.potentialHighMin);
  return { potentialScore: ps, performanceBand, potentialBand, box: nineBox(performanceBand, potentialBand) };
}

export const BOX_LABELS: Record<number, { en: string; ar: string }> = {
  1: { en: "Talent risk", ar: "موهبة معرضة للخطر" },
  2: { en: "Inconsistent performer", ar: "أداء متذبذب" },
  3: { en: "Solid professional", ar: "محترف متمكن" },
  4: { en: "Rough diamond", ar: "إمكانات غير مستثمرة" },
  5: { en: "Core contributor", ar: "مساهم أساسي" },
  6: { en: "High performer", ar: "أداء عالٍ" },
  7: { en: "Emerging potential", ar: "إمكانات ناشئة" },
  8: { en: "Growth employee", ar: "موظف واعد" },
  9: { en: "Future leader", ar: "قائد المستقبل" },
};

/**
 * Pool nomination guard. A nomination needs an approved assessment whose box
 * is eligible for the pool, plus a written justification. Nominating never
 * adds the employee to the pool: an authorised reviewer must approve it.
 */
export function assertPoolEligibility(input: {
  assessmentStatus: string;
  box: number;
  eligibleBoxes: number[];
  justification: string;
}): void {
  if (input.assessmentStatus !== "approved") {
    throw new DomainError("assessment_not_approved", "Pool nominations require an approved talent assessment.");
  }
  if (input.eligibleBoxes.length > 0 && !input.eligibleBoxes.includes(input.box)) {
    throw new DomainError("not_eligible", `9-box position ${input.box} is not eligible for this pool.`);
  }
  if (input.justification.trim().length < 15) {
    throw new DomainError("justification_required", "A nomination needs a written justification (at least 15 characters).");
  }
}

/** Every potential rating must carry written evidence: no undocumented high-potential labels. */
export function assertPotentialEvidence(criteria: PotentialCriterion[], evidence: Record<string, string>): void {
  const missing = criteria.filter((c) => (evidence[c.key] ?? "").trim().length < 15);
  if (missing.length) {
    throw new DomainError("evidence_required", `Add evidence (at least 15 characters) for: ${missing.map((c) => c.label).join(", ")}.`);
  }
}

export type Segment = "top_talent" | "high_potential" | "high_performer" | "core" | "at_risk";

/** Talent segment from the 9-box position. */
export function segmentOf(box: number): Segment {
  if (box === 9) return "top_talent";
  if (box === 7 || box === 8) return "high_potential";
  if (box === 3 || box === 6) return "high_performer";
  if (box === 1) return "at_risk";
  return "core";
}

/** Critical talent: high impact of loss. Retention risk: critical and not low flight risk. */
export function criticality(a: { impactOfLoss: string; flightRisk: string }) {
  const critical = a.impactOfLoss === "high";
  return { critical, retentionRisk: critical && a.flightRisk !== "low" ? (a.flightRisk === "high" ? "high" : "medium") : null };
}

/** Box movement between two approved assessments, by combined performance + potential band. */
export function boxMovement(prev: number | null, next: number): "new" | "up" | "down" | "same" {
  if (prev == null) return "new";
  const score = (box: number) => ((box - 1) % 3) + Math.floor((box - 1) / 3);
  const d = score(next) - score(prev);
  return d > 0 ? "up" : d < 0 ? "down" : prev === next ? "same" : "same";
}

/**
 * Succession risk of a talent pool (0–100, higher = riskier). Transparent
 * components: share of approved members with no approved successor
 * nomination, share at high flight risk, and share with no ready-now
 * nomination. An empty pool is maximal risk.
 */
export function poolPipelineRisk(members: { flightRisk: string | null; approvedNominations: number; readyNowNominations: number }[]) {
  if (members.length === 0) return { score: 100, unplaced: 0, highFlight: 0, notReadyNow: 0, size: 0 };
  const n = members.length;
  const unplaced = members.filter((m) => m.approvedNominations === 0).length;
  const highFlight = members.filter((m) => m.flightRisk === "high").length;
  const notReadyNow = members.filter((m) => m.readyNowNominations === 0).length;
  const score = Math.round(((unplaced / n) * 0.4 + (highFlight / n) * 0.35 + (notReadyNow / n) * 0.25) * 100);
  return { score, unplaced, highFlight, notReadyNow, size: n };
}
