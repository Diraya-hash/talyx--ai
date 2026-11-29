// IDP rules: 70-20-10 classification, plan validity and progress.

import { DomainError, round2 } from "./performance";

export type DevelopmentMethod =
  | "stretch_assignment"
  | "job_rotation"
  | "on_the_job_project"
  | "coaching"
  | "mentoring"
  | "peer_learning"
  | "formal_learning"
  | "certification";

export type Bucket = "experience" | "exposure" | "education";

/** 70 = experience (on the job), 20 = exposure (through others), 10 = education (formal). */
export const METHOD_BUCKET: Record<DevelopmentMethod, Bucket> = {
  stretch_assignment: "experience",
  job_rotation: "experience",
  on_the_job_project: "experience",
  coaching: "exposure",
  mentoring: "exposure",
  peer_learning: "exposure",
  formal_learning: "education",
  certification: "education",
};

export const TARGET_MIX: Record<Bucket, number> = { experience: 0.7, exposure: 0.2, education: 0.1 };

export function developmentMix(methods: DevelopmentMethod[]): {
  mix: Record<Bucket, number>;
  balanced: boolean;
  notes: string[];
} {
  const mix: Record<Bucket, number> = { experience: 0, exposure: 0, education: 0 };
  if (methods.length === 0) return { mix, balanced: false, notes: ["The plan has no development actions yet."] };
  for (const m of methods) mix[METHOD_BUCKET[m]]++;
  for (const k of Object.keys(mix) as Bucket[]) mix[k] = round2(mix[k] / methods.length);
  const notes: string[] = [];
  if (mix.education > 0.4) notes.push("More than 40% of actions are formal learning; add on-the-job experience.");
  if (mix.experience < 0.4) notes.push("Less than 40% of actions are experiential (stretch, rotation, projects).");
  if (mix.exposure === 0) notes.push("No coaching, mentoring or peer learning is planned.");
  return { mix, balanced: notes.length === 0, notes };
}

export type ActionStatus = "not_started" | "in_progress" | "completed" | "blocked" | "cancelled";

export type ActionInput = {
  title: string;
  description: string;
  successCriteria: string;
  startDate: string;
  dueDate: string;
};

export function validateAction(a: ActionInput): void {
  if (!a.title.trim()) throw new DomainError("invalid_action", "An action needs a title.");
  if (!a.description.trim()) throw new DomainError("invalid_action", "An action needs a description.");
  if (a.successCriteria.trim().length < 10) {
    throw new DomainError("invalid_action", "An action needs measurable success criteria (at least 10 characters).");
  }
  if (a.dueDate < a.startDate) throw new DomainError("invalid_action", "The due date cannot be before the start date.");
}

/** Completing an action requires evidence of completion. */
export function assertCompletion(status: ActionStatus, evidence: string | null | undefined): void {
  if (status === "completed" && (!evidence || evidence.trim().length < 10)) {
    throw new DomainError("evidence_required", "Completed actions need evidence of completion (at least 10 characters).");
  }
}

/** Plan progress: mean progress of non-cancelled actions; completed actions count as 100. */
export function planProgress(actions: { status: ActionStatus; progress: number }[]): number {
  const live = actions.filter((a) => a.status !== "cancelled");
  if (live.length === 0) return 0;
  return Math.round(live.reduce((s, a) => s + (a.status === "completed" ? 100 : a.progress), 0) / live.length);
}

/** An IDP can be submitted for approval once every objective has at least one action. */
export function assertSubmittable(objectives: { id: string; actionCount: number }[]): void {
  if (objectives.length === 0) throw new DomainError("incomplete_plan", "Add at least one development objective.");
  const empty = objectives.filter((o) => o.actionCount === 0);
  if (empty.length) throw new DomainError("incomplete_plan", `${empty.length} objective(s) have no development actions.`);
}

export function overdue(a: { status: ActionStatus; dueDate: string }, today: string): boolean {
  return a.dueDate < today && a.status !== "completed" && a.status !== "cancelled";
}
