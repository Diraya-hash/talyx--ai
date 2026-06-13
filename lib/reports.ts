// Executive report generation — composes board-ready summaries from TALYX data.

import {
  employees,
  criticalRoles,
  orgMetrics,
  learningKpis,
  departmentLearning,
  talentPools,
  atRiskCount,
  readyNowCount,
} from "./mock-data";

export type ReportKpi = { label: string; value: string };

export type GeneratedReport = {
  title: string;
  subtitle: string;
  kpis: ReportKpi[];
  narrative: string[];
  findings: string[];
};

export type ReportTemplate = {
  id: string;
  name: string;
  description: string;
  cadence: string;
};

export const reportTemplates: ReportTemplate[] = [
  {
    id: "exec-talent",
    name: "Executive Talent Summary",
    description: "Board-level snapshot of headcount, HiPos, readiness and risk.",
    cadence: "Quarterly",
  },
  {
    id: "succession-health",
    name: "Succession Health",
    description: "Critical role coverage, bench strength and vacancy risk.",
    cadence: "Quarterly",
  },
  {
    id: "learning-skills",
    name: "Learning & Skills",
    description: "Completion, learning hours and skills readiness by department.",
    cadence: "Monthly",
  },
  {
    id: "retention-risk",
    name: "Retention Risk",
    description: "Flight-risk concentration and high-potential exposure.",
    cadence: "Monthly",
  },
];

export function generateReport(id: string): GeneratedReport {
  switch (id) {
    case "succession-health": {
      const vacant = criticalRoles.filter((r) => r.incumbent === "Vacant").length;
      const noReady = criticalRoles.filter(
        (r) => !r.successors.some((s) => s.readiness === "ready_now")
      ).length;
      return {
        title: "Succession Health",
        subtitle: "Critical role coverage & bench strength",
        kpis: [
          { label: "Succession Readiness", value: `${orgMetrics.successionReadiness}%` },
          { label: "Critical Roles at Risk", value: String(orgMetrics.criticalRolesAtRisk) },
          { label: "Bench Strength", value: String(orgMetrics.bench) },
          { label: "Ready-Now Talent", value: String(readyNowCount) },
        ],
        narrative: [
          `Of ${criticalRoles.length} business-critical roles, ${vacant} are currently vacant and ${noReady} lack a ready-now successor. Overall succession readiness stands at ${orgMetrics.successionReadiness}%, up 4.1 points this quarter.`,
          `Bench strength has grown to ${orgMetrics.bench} identified successors, but depth is uneven — several critical roles rely on a single named successor, creating concentration risk if that individual leaves or is promoted.`,
        ],
        findings: [
          `${noReady} critical role(s) have no ready-now successor — prioritise acceleration or external sourcing.`,
          "Thin benches (≤1 successor) should be deepened before the next planning cycle.",
          "Calibration sessions should validate readiness ratings org-wide.",
        ],
      };
    }
    case "learning-skills": {
      const sorted = [...departmentLearning].sort((a, b) => b.completion - a.completion);
      const top = sorted[0];
      const bottom = sorted[sorted.length - 1];
      return {
        title: "Learning & Skills",
        subtitle: "Completion, hours & skills readiness",
        kpis: [
          { label: "Completion Rate", value: `${learningKpis.completionRate}%` },
          { label: "Learning Hours", value: learningKpis.learningHours.toLocaleString() },
          { label: "Hrs / Employee", value: `${learningKpis.hoursPerEmployee}h` },
          { label: "Skills Readiness", value: `${learningKpis.skillsReadiness}%` },
        ],
        narrative: [
          `Learning completion reached ${learningKpis.completionRate}% with ${learningKpis.learningHours.toLocaleString()} hours delivered (${learningKpis.hoursPerEmployee}h per employee). Skills readiness is ${learningKpis.skillsReadiness}% and trending up.`,
          `${top.dept} leads on completion at ${top.completion}%, while ${bottom.dept} lags at ${bottom.completion}% with only ${bottom.hours}h per employee — the clearest opportunity to lift the org-wide average.`,
        ],
        findings: [
          `Address low engagement in ${bottom.dept} (capacity vs. relevance of current catalogue).`,
          "Data-Driven Decision Making remains the most impactful shared skill gap to close.",
          "Set a minimum learning-hours floor for lagging departments.",
        ],
      };
    }
    case "retention-risk": {
      const high = employees.filter((e) => e.retentionRisk === "high");
      const hipoAtRisk = high.filter((e) => e.isHiPo);
      return {
        title: "Retention Risk",
        subtitle: "Flight-risk concentration & HiPo exposure",
        kpis: [
          { label: "At Risk (total)", value: String(atRiskCount) },
          { label: "High Risk", value: String(high.length) },
          { label: "HiPos at High Risk", value: String(hipoAtRisk.length) },
          { label: "Avg Tenure", value: `${orgMetrics.avgTenure}y` },
        ],
        narrative: [
          `${atRiskCount} employees are flagged at elevated retention risk, ${high.length} of them high risk. Critically, ${hipoAtRisk.length} high-potentials sit in the high-risk band — direct exposure to the leadership pipeline.`,
          `Risk concentrates in shorter-tenure, high-performing talent. Without intervention, departures here would remove ready and near-ready successors and reopen recently-closed skill gaps.`,
        ],
        findings: [
          "Pair every high-risk HiPo with an executive mentor and a visible stretch assignment.",
          "Run stay-interviews for the high-risk group within two weeks.",
          "Benchmark compensation for flagged roles against market.",
        ],
      };
    }
    case "exec-talent":
    default:
      return {
        title: "Executive Talent Summary",
        subtitle: "Organization-wide talent snapshot",
        kpis: [
          { label: "Headcount", value: orgMetrics.headcount.toLocaleString() },
          { label: "High Potentials", value: String(orgMetrics.hipo) },
          { label: "Succession Readiness", value: `${orgMetrics.successionReadiness}%` },
          { label: "Open Skill Gaps", value: String(orgMetrics.skillGaps) },
        ],
        narrative: [
          `TALYX is tracking ${orgMetrics.headcount.toLocaleString()} employees with ${orgMetrics.hipo} identified high-potentials. Succession readiness is ${orgMetrics.successionReadiness}% and learning completion ${orgMetrics.learningCompletion}%, both trending positively.`,
          `${atRiskCount} employees carry elevated retention risk and ${orgMetrics.criticalRolesAtRisk} critical roles are flagged at risk. Active talent pools span ${talentPools.map((p) => p.name).join(", ")}, covering ${talentPools.reduce((s, p) => s + p.count, 0)} individuals.`,
        ],
        findings: [
          "Protect high-risk high-potentials — they are the largest single threat to the pipeline.",
          `Close the ${orgMetrics.skillGaps} open skill gaps, led by Data-Driven Decision Making.`,
          "Deepen thin succession benches on critical roles ahead of the next cycle.",
        ],
      };
  }
}
