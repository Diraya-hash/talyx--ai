// Learning needs analysis rules: gap derivation, prioritisation, and
// root-cause-driven intervention selection. Training is recommended only when
// the evidence points at a knowledge or skill cause.

import { DomainError, round2 } from "./performance";

export type RootCause =
  | "knowledge"
  | "skill"
  | "behavioral"
  | "process"
  | "technology"
  | "organizational"
  | "resource";

export type InterventionType =
  | "formal_learning"
  | "coaching"
  | "mentoring"
  | "job_rotation"
  | "stretch_assignment"
  | "process_improvement"
  | "technology_enablement"
  | "organizational_intervention";

export const ROOT_CAUSES: RootCause[] = [
  "knowledge",
  "skill",
  "behavioral",
  "process",
  "technology",
  "organizational",
  "resource",
];

/** Causes an individual can close by learning; the rest are environmental barriers. */
export const LEARNABLE_CAUSES: ReadonlySet<RootCause> = new Set(["knowledge", "skill", "behavioral"]);

/** Which interventions address which cause, in order of preference. */
export const INTERVENTIONS_BY_CAUSE: Record<RootCause, InterventionType[]> = {
  knowledge: ["formal_learning", "mentoring"],
  skill: ["stretch_assignment", "coaching", "formal_learning", "job_rotation"],
  behavioral: ["coaching", "mentoring"],
  process: ["process_improvement"],
  technology: ["technology_enablement"],
  organizational: ["organizational_intervention"],
  resource: ["organizational_intervention"],
};

export type CompetencyGapInput = {
  competencyId: string;
  requiredLevel: number;
  /** Latest assessed level; null when never assessed. */
  currentLevel: number | null;
};

/**
 * Gap between required and assessed proficiency. Unassessed competencies are
 * reported separately rather than guessed, so they never inflate gap counts.
 */
export function competencyGaps(inputs: CompetencyGapInput[]): {
  gaps: (CompetencyGapInput & { currentLevel: number; gap: number })[];
  unassessed: string[];
} {
  const gaps: (CompetencyGapInput & { currentLevel: number; gap: number })[] = [];
  const unassessed: string[] = [];
  for (const i of inputs) {
    if (i.currentLevel == null) {
      unassessed.push(i.competencyId);
      continue;
    }
    const gap = i.requiredLevel - i.currentLevel;
    if (gap > 0) gaps.push({ ...i, currentLevel: i.currentLevel, gap });
  }
  gaps.sort((a, b) => b.gap - a.gap);
  return { gaps, unassessed };
}

/**
 * Priority score (0–100): severity × business impact × urgency, scaled by reach.
 * - severity: gap size relative to the 4-point maximum gap on a 1–5 scale
 *   (performance and strategic gaps without levels count as severity 0.75)
 * - impact and urgency: 1–5 ratings recorded by the analyst
 * - reach: log-scaled affected headcount, so organisational gaps rank above
 *   one-person gaps of the same severity without drowning everything else.
 */
export function priorityScore(input: {
  currentLevel?: number | null;
  requiredLevel?: number | null;
  businessImpact: number;
  urgency: number;
  affectedHeadcount: number;
}): number {
  const { businessImpact, urgency, affectedHeadcount } = input;
  for (const [name, v] of [
    ["businessImpact", businessImpact],
    ["urgency", urgency],
  ] as const) {
    if (!Number.isInteger(v) || v < 1 || v > 5) {
      throw new DomainError("invalid_rating", `${name} must be an integer from 1 to 5.`);
    }
  }
  if (affectedHeadcount < 1) throw new DomainError("invalid_headcount", "Affected headcount must be at least 1.");
  const severity =
    input.currentLevel != null && input.requiredLevel != null
      ? Math.min(1, Math.max(0, (input.requiredLevel - input.currentLevel) / 4))
      : 0.75;
  const reach = 1 + Math.log10(affectedHeadcount) / 2; // 1 person → 1.0, 100 people → 2.0
  const raw = severity * (businessImpact / 5) * (urgency / 5) * reach;
  return round2(Math.min(100, (raw / 2) * 100));
}

export function priorityBand(score: number): "critical" | "high" | "medium" | "low" {
  if (score >= 40) return "critical";
  if (score >= 25) return "high";
  if (score >= 12) return "medium";
  return "low";
}

export type CauseFinding = { category: RootCause; confidence: number };

export type InterventionSuggestion = {
  type: InterventionType;
  addresses: RootCause;
  rationale: string;
};

/**
 * Suggest interventions from the documented root causes. Causes below 0.3
 * confidence are treated as unconfirmed and ignored. Formal learning is only
 * proposed for knowledge/skill causes, never for process, technology,
 * organisational or resource barriers.
 */
export function suggestInterventions(causes: CauseFinding[]): {
  suggestions: InterventionSuggestion[];
  trainingAppropriate: boolean;
  dominantBarrier: RootCause | null;
} {
  const confirmed = causes.filter((c) => c.confidence >= 0.3).sort((a, b) => b.confidence - a.confidence);
  const suggestions: InterventionSuggestion[] = [];
  const seen = new Set<InterventionType>();
  for (const c of confirmed) {
    const options = INTERVENTIONS_BY_CAUSE[c.category];
    // Strongest causes get two options, weaker ones get their primary option.
    for (const type of options.slice(0, c.confidence >= 0.6 ? 2 : 1)) {
      if (seen.has(type)) continue;
      seen.add(type);
      suggestions.push({
        type,
        addresses: c.category,
        rationale: `Addresses a ${c.category} cause documented at ${Math.round(c.confidence * 100)}% confidence.`,
      });
    }
  }
  const trainingAppropriate = suggestions.some((s) => s.type === "formal_learning");
  const environmental = confirmed.filter((c) => !LEARNABLE_CAUSES.has(c.category));
  return {
    suggestions,
    trainingAppropriate,
    dominantBarrier: environmental[0]?.category ?? null,
  };
}

/** Roll individual gaps up into an organisational view per competency. */
export function consolidateGaps<
  T extends { competencyId: string | null; priorityScore: number; affectedHeadcount: number },
>(gaps: T[]): { competencyId: string | null; gapCount: number; headcount: number; maxPriority: number; meanPriority: number }[] {
  const byKey = new Map<string | null, T[]>();
  for (const g of gaps) byKey.set(g.competencyId, [...(byKey.get(g.competencyId) ?? []), g]);
  return [...byKey.entries()]
    .map(([competencyId, list]) => ({
      competencyId,
      gapCount: list.length,
      headcount: list.reduce((s, g) => s + g.affectedHeadcount, 0),
      maxPriority: Math.max(...list.map((g) => g.priorityScore)),
      meanPriority: round2(list.reduce((s, g) => s + g.priorityScore, 0) / list.length),
    }))
    .sort((a, b) => b.maxPriority - a.maxPriority || b.headcount - a.headcount);
}
