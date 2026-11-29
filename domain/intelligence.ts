// TALYX intelligence engine.
//
// Deterministic, explainable rules over the shared employee record. Every
// recommendation lists the evidence it was derived from (record ids plus a
// plain statement), so a reviewer can trace it back to source data. The
// engine never changes data: sensitive outcomes (talent pools, succession,
// improvement plans) are flagged `requiresApproval` and must be actioned by an
// authorised person through the normal workflow.

import type { EvidenceRef } from "@/db/schema";
import { LEARNABLE_CAUSES, type RootCause, suggestInterventions } from "./lna";
import { overdue, type ActionStatus } from "./idp";

export type RecommendationType =
  | "create_idp"
  | "add_idp_objective"
  | "succession_gap"
  | "assess_potential"
  | "consider_talent_pool"
  | "consider_improvement_plan"
  | "escalate_barrier"
  | "follow_up_overdue";

export type Recommendation = {
  /** Stable key so the UI can de-duplicate and track decisions. */
  key: string;
  type: RecommendationType;
  severity: "high" | "medium" | "low";
  requiresApproval: boolean;
  /** Values interpolated into the localized message for this type. */
  params: Record<string, string | number>;
  /** Suggested development methods / interventions, where relevant. */
  suggestedMethods?: string[];
  evidence: EvidenceRef[];
};

export type EmployeeSnapshot = {
  employeeId: string;
  scaleMax: number;
  latestReview: { id: string; rating: number; finalized: boolean; cycleName: string } | null;
  /** Required vs latest assessed level for the employee's current position. */
  competencyGaps: {
    competencyId: string;
    competencyName: string;
    category: string;
    required: number;
    current: number;
    assessmentId: string;
  }[];
  latestTalentAssessment: { id: string; status: string; box: number; createdAt: string; cycleName?: string | null } | null;
  poolIds: string[];
  eligiblePools: { id: string; name: string; eligibleBoxes: number[] }[];
  nominations: {
    id: string;
    status: string;
    positionTitle: string;
    readinessLabel: string;
    gaps: { competencyId: string; competencyName: string; required: number; current: number | null }[];
  }[];
  activeIdp: {
    id: string;
    objectiveCompetencyIds: string[];
    actions: { id: string; title: string; status: ActionStatus; dueDate: string }[];
  } | null;
  hasOpenImprovementPlan: boolean;
  lnaGaps: {
    id: string;
    competencyId: string | null;
    description: string;
    causes: { category: RootCause; confidence: number }[];
  }[];
  today: string;
};

export function analyzeEmployee(s: EmployeeSnapshot): Recommendation[] {
  const recs: Recommendation[] = [];
  const reviewEvidence: EvidenceRef[] = s.latestReview
    ? [
        {
          kind: "review",
          id: s.latestReview.id,
          note: `${s.latestReview.cycleName}: rated ${s.latestReview.rating} of ${s.scaleMax}${s.latestReview.finalized ? "" : " (not yet finalized)"}`,
        },
      ]
    : [];
  const rating = s.latestReview?.rating ?? null;
  const highPerformer = rating != null && rating >= s.scaleMax * 0.8;
  const lowPerformer = rating != null && s.latestReview!.finalized && rating <= s.scaleMax * 0.4;
  const idpCovers = new Set(s.activeIdp?.objectiveCompetencyIds ?? []);
  const lnaByCompetency = new Map(s.lnaGaps.filter((g) => g.competencyId).map((g) => [g.competencyId!, g]));

  // 1. Competency gaps not yet addressed by the IDP.
  const uncovered = s.competencyGaps.filter((g) => !idpCovers.has(g.competencyId));
  if (uncovered.length > 0 && !s.activeIdp) {
    recs.push({
      key: "create_idp",
      type: "create_idp",
      severity: uncovered.some((g) => g.required - g.current >= 2) ? "high" : "medium",
      requiresApproval: false,
      params: { gapCount: uncovered.length },
      evidence: [
        ...reviewEvidence,
        ...uncovered.map<EvidenceRef>((g) => ({
          kind: "competency_assessment",
          id: g.assessmentId,
          note: `${g.competencyName}: assessed ${g.current}, position requires ${g.required}`,
        })),
      ],
    });
  }
  for (const g of uncovered) {
    const lna = lnaByCompetency.get(g.competencyId);
    // Methods follow the documented root cause when an LNA exists; otherwise
    // experiential methods first, never training by default.
    const fromCauses = lna ? suggestInterventions(lna.causes).suggestions.map((x) => x.type) : [];
    const methods =
      fromCauses.length > 0
        ? fromCauses
        : g.category === "leadership"
          ? ["stretch_assignment", "coaching", "mentoring"]
          : ["on_the_job_project", "coaching"];
    const evidence: EvidenceRef[] = [
      {
        kind: "competency_assessment",
        id: g.assessmentId,
        note: `${g.competencyName}: assessed ${g.current}, position requires ${g.required}`,
      },
      ...reviewEvidence,
    ];
    if (lna) evidence.push({ kind: "lna_gap", id: lna.id, note: lna.description });
    recs.push({
      key: `add_idp_objective:${g.competencyId}`,
      type: "add_idp_objective",
      severity: g.required - g.current >= 2 || (highPerformer && g.category === "leadership") ? "high" : "medium",
      requiresApproval: false,
      params: {
        competency: g.competencyName,
        current: g.current,
        required: g.required,
        profile: highPerformer ? "high_performer" : "standard",
        causeAnalysis: fromCauses.length > 0 ? "documented" : "pending",
      },
      suggestedMethods: methods,
      evidence,
    });
  }

  // 2. Successor gaps for target positions.
  for (const n of s.nominations.filter((n) => n.status === "approved" || n.status === "nominated")) {
    const open = n.gaps.filter((g) => g.current == null || g.current < g.required);
    const notInIdp = open.filter((g) => !idpCovers.has(g.competencyId));
    if (notInIdp.length === 0) continue;
    recs.push({
      key: `succession_gap:${n.id}`,
      type: "succession_gap",
      severity: "medium",
      requiresApproval: false,
      params: {
        position: n.positionTitle,
        readiness: n.readinessLabel,
        competencies: notInIdp.map((g) => g.competencyName).join(", "),
      },
      suggestedMethods: ["stretch_assignment", "job_rotation", "mentoring"],
      evidence: [
        { kind: "nomination", id: n.id, note: `Nominated for ${n.positionTitle} (${n.readinessLabel}, ${n.status})` },
        ...notInIdp.map<EvidenceRef>((g) => ({
          kind: "nomination",
          id: n.id,
          note: `${g.competencyName}: ${g.current ?? "not assessed"} vs ${g.required} required for ${n.positionTitle}`,
        })),
      ],
    });
  }

  // 3. Potential assessment missing or older than the latest finalized review.
  if (s.latestReview?.finalized && !s.latestTalentAssessment) {
    recs.push({
      key: "assess_potential",
      type: "assess_potential",
      severity: highPerformer ? "high" : "low",
      requiresApproval: true,
      params: { cycle: s.latestReview.cycleName },
      evidence: reviewEvidence,
    });
  }

  // 4. Pool eligibility: only from an approved assessment, and only as a prompt for a human decision.
  const ta = s.latestTalentAssessment;
  if (ta && ta.status === "approved") {
    for (const p of s.eligiblePools) {
      if (s.poolIds.includes(p.id) || !p.eligibleBoxes.includes(ta.box)) continue;
      recs.push({
        key: `consider_talent_pool:${p.id}`,
        type: "consider_talent_pool",
        severity: "medium",
        requiresApproval: true,
        params: { pool: p.name, box: ta.box },
        evidence: [
          { kind: "talent_assessment", id: ta.id, note: `Approved assessment places the employee in box ${ta.box}` },
          ...reviewEvidence,
        ],
      });
    }
  }

  // 5. Sustained low performance with no improvement plan.
  if (lowPerformer && !s.hasOpenImprovementPlan) {
    recs.push({
      key: "consider_improvement_plan",
      type: "consider_improvement_plan",
      severity: "high",
      requiresApproval: true,
      params: { rating: rating!, scaleMax: s.scaleMax },
      evidence: reviewEvidence,
    });
  }

  // 6. Environmental barriers: route to process/technology/organisation owners, not to training.
  for (const g of s.lnaGaps) {
    const barrier = g.causes
      .filter((c) => c.confidence >= 0.5 && !LEARNABLE_CAUSES.has(c.category))
      .sort((a, b) => b.confidence - a.confidence)[0];
    if (!barrier) continue;
    recs.push({
      key: `escalate_barrier:${g.id}`,
      type: "escalate_barrier",
      severity: "medium",
      requiresApproval: false,
      params: { cause: barrier.category, gap: g.description },
      suggestedMethods: suggestInterventions([barrier]).suggestions.map((x) => x.type),
      evidence: [{ kind: "lna_gap", id: g.id, note: `${barrier.category} cause at ${Math.round(barrier.confidence * 100)}% confidence` }],
    });
  }

  // 7. Overdue development actions.
  const late = (s.activeIdp?.actions ?? []).filter((a) => overdue(a, s.today));
  if (late.length > 0) {
    recs.push({
      key: "follow_up_overdue",
      type: "follow_up_overdue",
      severity: late.length > 1 ? "high" : "medium",
      requiresApproval: false,
      params: { count: late.length, titles: late.map((a) => a.title).join(", ") },
      evidence: late.map<EvidenceRef>((a) => ({ kind: "development_action", id: a.id, note: `${a.title}: due ${a.dueDate}` })),
    });
  }

  const order = { high: 0, medium: 1, low: 2 } as const;
  return recs.sort((a, b) => order[a.severity] - order[b.severity]);
}
