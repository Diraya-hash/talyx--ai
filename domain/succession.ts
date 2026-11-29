// Succession rules: position criticality, coverage, and vacancy risk.

import { DomainError, round2 } from "./performance";

export type CriticalityInput = {
  strategicImpact: number;
  talentScarcity: number;
  vacancyRisk: number;
  timeToFill: number;
};

/** Weights used for the criticality score (sum to 1). */
export const CRITICALITY_WEIGHTS: Record<keyof CriticalityInput, number> = {
  strategicImpact: 0.4,
  talentScarcity: 0.25,
  vacancyRisk: 0.2,
  timeToFill: 0.15,
};

export const CRITICAL_THRESHOLD = 3.5;

export function criticalityScore(input: CriticalityInput): { score: number; isCritical: boolean } {
  let score = 0;
  for (const [k, w] of Object.entries(CRITICALITY_WEIGHTS) as [keyof CriticalityInput, number][]) {
    const v = input[k];
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new DomainError("invalid_rating", `${k} must be an integer from 1 to 5.`);
    score += v * w;
  }
  score = round2(score);
  return { score, isCritical: score >= CRITICAL_THRESHOLD };
}

export type ReadinessLevel = { id: string; code: string; sortOrder: number; countsAsReadyNow: boolean; countsAsCoverage: boolean };

export type NominationForCoverage = { status: string; readinessLevelId: string };

/** Coverage counts only approved nominations: nominations awaiting approval are pipeline, not cover. */
export function coverage(nominations: NominationForCoverage[], levels: ReadinessLevel[]) {
  const byId = new Map(levels.map((l) => [l.id, l]));
  const approved = nominations.filter((n) => n.status === "approved");
  const readyNow = approved.filter((n) => byId.get(n.readinessLevelId)?.countsAsReadyNow).length;
  const pipeline = approved.filter((n) => byId.get(n.readinessLevelId)?.countsAsCoverage).length;
  const pending = nominations.filter((n) => n.status === "nominated").length;
  return { readyNow, pipeline, pending, approved: approved.length };
}

export type RiskLevel = "low" | "medium" | "high" | "critical";

/** Machine-readable reasons; the UI localizes them (succession.reasons.*). */
export type RiskReason = "no_ready_now" | "no_emergency_cover" | "no_pipeline" | "single_ready_now" | "incumbent_flight_risk";

/**
 * Vacancy risk of a position combines how likely it is to fall vacant with
 * how covered it is:
 * - critical: critical position with no ready-now successor and no emergency cover
 * - high: no ready-now successor, or no pipeline at all
 * - medium: one ready-now successor only
 * - low: two or more ready-now successors
 */
export function vacancyRisk(input: {
  isCritical: boolean;
  readyNow: number;
  pipeline: number;
  hasEmergencyCover: boolean;
  incumbentFlightRisk?: "low" | "medium" | "high" | null;
}): { level: RiskLevel; reasons: RiskReason[] } {
  const reasons: RiskReason[] = [];
  let level: RiskLevel;
  if (input.readyNow === 0) {
    reasons.push("no_ready_now");
    if (input.isCritical && !input.hasEmergencyCover) {
      reasons.push("no_emergency_cover");
      level = "critical";
    } else level = "high";
  } else if (input.pipeline === 0) {
    reasons.push("no_pipeline");
    level = "high";
  } else if (input.readyNow === 1) {
    reasons.push("single_ready_now");
    level = "medium";
  } else level = "low";

  if (input.incumbentFlightRisk === "high" && level !== "critical") {
    reasons.push("incumbent_flight_risk");
    level = level === "low" ? "medium" : level === "medium" ? "high" : level;
  }
  return { level, reasons };
}

/** A readiness change must be backed by evidence. */
export function assertReadinessEvidence(evidence: string): void {
  if (evidence.trim().length < 15) {
    throw new DomainError("evidence_required", "Readiness assessments need supporting evidence (at least 15 characters).");
  }
}
