// LNA — AI development recommendation engine.
// Maps a competency gap to a 70:20:10 development recommendation. Curated
// suggestions per competency, with a sensible generic fallback. Same
// provider-agnostic contract as the assistant: pure (input -> recommendation).

import { type Competency, proficiencyLabels, type Proficiency } from "./mock-data";

export type Recommendation = {
  competency: string;
  category: Competency["category"];
  from: Proficiency;
  to: Proficiency;
  gap: number;
  priority: "high" | "medium" | "low";
  rationale: string;
  method: { experiential: string; social: string; formal: string };
};

const CURATED: Record<
  string,
  { experiential: string; social: string; formal: string }
> = {
  "Strategic Workforce Planning": {
    experiential: "Own the capacity plan for one business unit through the next cycle.",
    social: "Shadow the Head of People Analytics in quarterly planning reviews.",
    formal: "Strategic Workforce Planning certification (SHRM/CIPD).",
  },
  "Learning Program Design": {
    experiential: "Redesign one flagship programme using ADDIE end-to-end.",
    social: "Join a design critique circle with two senior L&D peers.",
    formal: "Instructional design micro-credential (ATD).",
  },
  "Stakeholder Management": {
    experiential: "Lead a cross-functional initiative with 3+ senior stakeholders.",
    social: "Secure a sponsor and run monthly influence check-ins.",
    formal: "Influencing Without Authority workshop.",
  },
  "Data-Driven Decision Making": {
    experiential: "Build and present a people-analytics dashboard to leadership.",
    social: "Bi-weekly mentoring with the People Analytics lead.",
    formal: "People Analytics Foundations course.",
  },
  "Coaching & Mentoring": {
    experiential: "Coach two early-career talents through a full cycle.",
    social: "Peer-coaching triad with structured feedback.",
    formal: "ICF-aligned coaching foundations.",
  },
  "Change Leadership": {
    experiential: "Sponsor adoption of a new way of working for one team.",
    social: "Partner with a change-management practitioner as a thinking partner.",
    formal: "Leading Through Change programme.",
  },
  "AI in Learning": {
    experiential: "Pilot an AI-assisted learning workflow for one cohort.",
    social: "Join the regional L&D AI community of practice.",
    formal: "Applied AI for People Teams course.",
  },
  "Vendor & Budget Management": {
    experiential: "Run one end-to-end vendor selection and negotiation.",
    social: "Co-review contracts with Procurement monthly.",
    formal: "Commercial acumen for L&D workshop.",
  },
};

function generic(name: string) {
  return {
    experiential: `Take on a stretch assignment that requires applying ${name} directly.`,
    social: `Find a mentor strong in ${name} and meet bi-weekly.`,
    formal: `Complete a focused course on ${name}.`,
  };
}

export function recommend(
  c: Competency & { currentLevel: Proficiency; gap: number; priority: "high" | "medium" | "low" }
): Recommendation {
  const method = CURATED[c.name] ?? generic(c.name);
  const rationale =
    c.gap >= 2
      ? `A ${c.gap}-level gap from ${proficiencyLabels[c.currentLevel]} to ${proficiencyLabels[c.targetLevel]} — a priority for the next cycle.`
      : c.gap === 1
        ? `One level from target (${proficiencyLabels[c.targetLevel]}); achievable this cycle with focused practice.`
        : `At or above target — maintain through stretch and sharing.`;
  return {
    competency: c.name,
    category: c.category,
    from: c.currentLevel,
    to: c.targetLevel,
    gap: c.gap,
    priority: c.priority,
    rationale,
    method,
  };
}
