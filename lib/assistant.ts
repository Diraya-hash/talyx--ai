// TALYX AI Assistant — a deterministic retrieval/rules engine that answers
// HR & talent questions over the in-app data and recommends interventions.
//
// This is intentionally provider-agnostic: `generateAnswer` is a pure function
// (query + data -> structured answer). To go live, swap the body for a Claude
// API call (server route) that's given the same data as tool context and asked
// to return { content, interventions }. The UI contract stays identical.

import {
  employees,
  criticalRoles,
  orgMetrics,
  departmentLearning,
  learningKpis,
  talentPools,
  atRiskCount,
  readyNowCount,
} from "./mock-data";

export type AssistantAnswer = {
  content: string;
  /** Recommended interventions / next actions surfaced as chips. */
  interventions?: string[];
};

export const suggestedPrompts = [
  "Who is at retention risk?",
  "Which roles have no ready successor?",
  "Where are our biggest skill gaps?",
  "How is learning completion trending?",
  "Who is ready for promotion now?",
];

function list(names: string[], max = 6): string {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return shown.join(", ") + (extra > 0 ? `, and ${extra} more` : "");
}

export function generateAnswer(query: string): AssistantAnswer {
  const q = query.toLowerCase();

  // --- Retention / flight risk ---
  if (/(retention|flight|risk|attrition|leav)/.test(q)) {
    const high = employees.filter((e) => e.retentionRisk === "high");
    const hipoAtRisk = high.filter((e) => e.isHiPo);
    return {
      content: `${atRiskCount} employees are flagged at elevated retention risk (${high.length} high, ${atRiskCount - high.length} medium). Of the high-risk group, ${hipoAtRisk.length} are high-potentials: ${list(hipoAtRisk.map((e) => `${e.name} (${e.role})`))}.\n\nHigh-risk HiPos are the priority — losing them removes ready successors from the pipeline.`,
      interventions: [
        "Pair each high-risk HiPo with an executive mentor",
        "Offer stretch assignments tied to a visible Vision 2030 initiative",
        "Run stay-interviews within 2 weeks",
        "Review compensation against market for flagged roles",
      ],
    };
  }

  // --- Succession / successors / vacant roles ---
  if (/(success|successor|vacan|critical role|pipeline|bench)/.test(q)) {
    const vacant = criticalRoles.filter((r) => r.incumbent === "Vacant");
    const noReady = criticalRoles.filter(
      (r) => !r.successors.some((s) => s.readiness === "ready_now")
    );
    const thin = criticalRoles.filter((r) => r.successors.length <= 1);
    return {
      content: `Across ${criticalRoles.length} critical roles: ${vacant.length} vacant, ${noReady.length} without a ready-now successor, and ${thin.length} with a thin bench (≤1 successor).\n\nMost urgent: ${list(noReady.map((r) => `${r.title} (${r.riskLevel} risk)`))}. ${vacant.length ? `${vacant[0].title} is vacant — ${vacant[0].successors[0]?.name ?? "no successor"} is the strongest match (${vacant[0].successors[0]?.match ?? 0}%).` : ""}`,
      interventions: [
        "Accelerate development for ready-1-2yr successors on thin-bench roles",
        "Open external pipeline for roles with no internal ready-now match",
        "Schedule a calibration session for the highest-risk role family",
      ],
    };
  }

  // --- Ready now / promotion ---
  if (/(ready now|promot|ready for|move up|next step)/.test(q)) {
    const ready = employees.filter((e) => e.readiness === "ready_now");
    return {
      content: `${readyNowCount} employees are assessed ready-now: ${list(ready.map((e) => `${e.name} (${e.role})`))}.\n\nThese should be matched to open or soon-to-open roles before readiness decays or they disengage.`,
      interventions: [
        "Map ready-now talent to upcoming role openings",
        "Confirm readiness in the next calibration session",
        "Give ready-now HiPos an acting/secondment opportunity",
      ],
    };
  }

  // --- Skill gaps ---
  if (/(skill gap|gap|capability|competenc|upskill|reskill)/.test(q)) {
    return {
      content: `There are ${orgMetrics.skillGaps} open skill gaps org-wide (down 8 this quarter). The largest concentration is in Marketing, particularly Data-Driven Decision Making (-1.8 avg vs target). Strategic and Leadership categories show the lowest readiness bands.\n\nClosing Data-Driven Decision Making would lift multiple departments at once since it's a shared gating competency.`,
      interventions: [
        "Launch a cohort-based People Analytics programme for Marketing",
        "Add Data-Driven Decision Making to manager development plans",
        "Track gap closure as a quarterly OKR",
      ],
    };
  }

  // --- Learning completion / hours ---
  if (/(learning|completion|course|hours|training|l&d|development progr)/.test(q)) {
    const sorted = [...departmentLearning].sort((a, b) => b.completion - a.completion);
    const top = sorted[0];
    const bottom = sorted[sorted.length - 1];
    return {
      content: `Learning completion is at ${learningKpis.completionRate}% (+6 pts), with ${learningKpis.learningHours.toLocaleString()} hours delivered (${learningKpis.hoursPerEmployee}h per employee). ${top.dept} leads at ${top.completion}%; ${bottom.dept} lags at ${bottom.completion}% and ${bottom.hours}h per employee.\n\nSkills readiness sits at ${learningKpis.skillsReadiness}% and is trending up.`,
      interventions: [
        `Investigate low engagement in ${bottom.dept} (capacity or relevance?)`,
        "Promote the top-rated AI for People Teams course more widely",
        "Set a floor of 10h/employee for lagging departments",
      ],
    };
  }

  // --- Talent pools / hipo ---
  if (/(hipo|high.?potential|talent pool|top talent|segment)/.test(q)) {
    const hipos = employees.filter((e) => e.isHiPo);
    return {
      content: `${orgMetrics.hipo} high-potentials are identified org-wide (${hipos.length} in the calibrated sample). Active talent pools: ${list(talentPools.map((p) => `${p.name} (${p.count})`))}.\n\nThe Critical Retention pool is shrinking (-3%) — worth a closer look.`,
      interventions: [
        "Refresh HiPo identification ahead of the next review cycle",
        "Build targeted development plans for the Future Leaders pool",
      ],
    };
  }

  // --- Overview / headcount / default ---
  if (/(overview|headcount|summary|how are we|organi|status|dashboard)/.test(q)) {
    return {
      content: `Organization snapshot — ${orgMetrics.headcount.toLocaleString()} employees, ${orgMetrics.hipo} high-potentials, ${orgMetrics.skillGaps} open skill gaps, succession readiness ${orgMetrics.successionReadiness}%, learning completion ${orgMetrics.learningCompletion}%. ${orgMetrics.criticalRolesAtRisk} critical roles are flagged at risk.\n\nAsk me about retention risk, succession gaps, skill gaps, or learning performance for a deeper view.`,
    };
  }

  // --- Fallback ---
  return {
    content: `I can answer questions about talent, succession, learning, and skills using your TALYX data. Try one of the suggested questions, or ask about a specific department, risk, or role.`,
    interventions: suggestedPrompts.slice(0, 3),
  };
}
