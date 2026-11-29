// TALYX AI tools. Each tool is a thin, read-only wrapper over the same scoped
// services the screens use: authorization, reporting-line scope and tenant
// isolation are enforced by those services with the caller's context, never by
// the model. Every record a tool returns is registered as a numbered source;
// the assistant may only cite sources that exist in this registry.

import { and, eq, inArray } from "drizzle-orm";
import type Anthropic from "@anthropic-ai/sdk";
import type { Executor } from "@/db/client";
import { developmentActions, idps, lnaInterventions, lnaGaps, lnaRootCauses } from "@/db/schema";
import { overdue, type ActionStatus } from "@/domain/idp";
import type { Ctx } from "../context";
import { can, visibleEmployeeIds, type Permission } from "../rbac";
import { listEmployees } from "../services/org";
import { latestFinalizedReview } from "../services/performance";
import { successionOverview } from "../services/succession";
import { poolPipeline } from "../services/talent-intel";
import { listAnalyses } from "../services/lna";
import { reportCatalog, runReport } from "../services/reports";
import { employeeRecommendations } from "../services/intelligence";
import { positionFit, todayISO } from "../services/shared";

export type SourceKind = "position" | "employee" | "review" | "development_action" | "talent_pool" | "lna_analysis" | "report" | "department";

export type Source = { id: string; kind: SourceKind; label: string; href: string };

/** Records shown to the model in this conversation turn. */
export class SourceRegistry {
  private items: Source[] = [];
  add(kind: SourceKind, label: string, href: string): string {
    const existing = this.items.find((s) => s.kind === kind && s.href === href && s.label === label);
    if (existing) return existing.id;
    const id = `S${this.items.length + 1}`;
    this.items.push({ id, kind, label, href });
    return id;
  }
  has(id: string) {
    return this.items.some((s) => s.id === id);
  }
  list() {
    return [...this.items];
  }
}

/** Source kinds that make a recommendation a sensitive talent decision. */
export const SENSITIVE_KINDS: ReadonlySet<SourceKind> = new Set(["position", "talent_pool", "review"]);

type ToolRun = (db: Executor, ctx: Ctx, input: Record<string, unknown>, sources: SourceRegistry) => Promise<unknown>;

export type AssistantTool = {
  definition: Anthropic.Beta.BetaTool;
  /** The caller must hold this permission for the tool to be offered at all. */
  permission: Permission;
  /** Results touch talent or succession decisions. */
  sensitive: boolean;
  run: ToolRun;
};

const MAX_ROWS = 40;
const name = (en: string, ar: string | null | undefined, locale: "en" | "ar") => (locale === "ar" && ar ? ar : en);

function tool(
  def: { name: string; description: string; properties: Record<string, unknown>; required?: string[] },
  permission: Permission,
  sensitive: boolean,
  run: ToolRun
): AssistantTool {
  return {
    definition: {
      name: def.name,
      description: def.description,
      strict: true,
      input_schema: { type: "object", properties: def.properties, required: def.required ?? Object.keys(def.properties), additionalProperties: false },
    },
    permission,
    sensitive,
    run,
  };
}

export function buildTools(ctx: Ctx): AssistantTool[] {
  const reportKeys = reportCatalog(ctx).map((r) => r.key);
  const all: AssistantTool[] = [
    tool(
      {
        name: "critical_positions_succession",
        description:
          "Succession status of positions: criticality score, ready-now and pipeline successor counts, vacancy risk with reasons, and the named successors with readiness. Use for questions about critical roles, successors, coverage and vacancy risk.",
        properties: { only_without_ready_now: { type: "boolean", description: "Return only critical positions that have no approved ready-now successor." } },
      },
      "succession.view",
      true,
      async (db, c, input, sources) => {
        const o = await successionOverview(db, c);
        const rows = o.positions
          .filter((p) => p.plan || p.criticality?.isCritical)
          .filter((p) => !input.only_without_ready_now || (p.criticality?.isCritical && p.coverage.readyNow === 0));
        return {
          summary: o.summary,
          positions: rows.slice(0, MAX_ROWS).map((p) => ({
            source: sources.add("position", name(p.position.title, p.position.titleAr, c.locale), "/succession"),
            position: name(p.position.title, p.position.titleAr, c.locale),
            critical: p.criticality?.isCritical ?? false,
            criticality_score: p.criticality?.score ?? null,
            incumbent: p.incumbent ? name(p.incumbent.fullName, p.incumbent.fullNameAr, c.locale) : null,
            ready_now: p.coverage.readyNow,
            pipeline: p.coverage.pipeline,
            pending_nominations: p.coverage.pending,
            vacancy_risk: p.risk.level,
            risk_reasons: p.risk.reasons,
            emergency_successor: p.emergencySuccessor ? name(p.emergencySuccessor.fullName, p.emergencySuccessor.fullNameAr, c.locale) : null,
            successors: p.successors.map((s) => ({ name: name(s.fullName, s.fullNameAr, c.locale), readiness: s.readiness?.label ?? null, status: s.status })),
          })),
        };
      }
    ),
    tool(
      {
        name: "department_competency_gaps",
        description:
          "Competency gaps aggregated by department: for each competency, how many people are below their position's required level and the average shortfall. Covers only employees the user may see. Use for questions about which departments or competencies have the largest gaps.",
        properties: { department: { type: ["string", "null"], description: "Department name to filter on, or null for all departments." } },
      },
      "org.view",
      false,
      async (db, c, input, sources) => {
        const people = (await listEmployees(db, c)).filter((p) => p.status === "active" && p.positionId);
        const filter = typeof input.department === "string" ? input.department.toLowerCase() : null;
        const by = new Map<string, { department: string; people: number; gaps: Map<string, { competency: string; below: number; shortfall: number }> }>();
        for (const p of people) {
          const dept = name(p.departmentName ?? "—", p.departmentNameAr, c.locale);
          if (filter && !(p.departmentName ?? "").toLowerCase().includes(filter) && !(p.departmentNameAr ?? "").includes(input.department as string)) continue;
          const d = by.get(dept) ?? { department: dept, people: 0, gaps: new Map() };
          d.people++;
          for (const f of await positionFit(db, c.orgId, p.positionId!, p.id)) {
            if (f.currentLevel == null || f.currentLevel >= f.requiredLevel) continue;
            const g = d.gaps.get(f.competencyId) ?? { competency: name(f.name, f.nameAr, c.locale), below: 0, shortfall: 0 };
            g.below++;
            g.shortfall += f.requiredLevel - f.currentLevel;
            d.gaps.set(f.competencyId, g);
          }
          by.set(dept, d);
        }
        return {
          scope: c.role === "admin" || c.role === "hrbp" ? "organization" : "your reporting line",
          departments: [...by.values()]
            .map((d) => ({
              source: sources.add("department", `${d.department}: competency assessments of ${d.people} people`, "/reports?r=capability_gaps"),
              department: d.department,
              people_assessed_against_position: d.people,
              total_people_below_required: [...d.gaps.values()].reduce((s, g) => s + g.below, 0),
              gaps: [...d.gaps.values()]
                .sort((a, b) => b.below - a.below || b.shortfall - a.shortfall)
                .map((g) => ({ competency: g.competency, people_below: g.below, average_shortfall_levels: Math.round((g.shortfall / g.below) * 10) / 10 })),
            }))
            .sort((a, b) => b.total_people_below_required - a.total_people_below_required),
        };
      }
    ),
    tool(
      {
        name: "high_performers_with_development_needs",
        description:
          "Employees whose latest finalized performance rating is high (at least 80% of the scale) but who are below their position's required level in one or more competencies, optionally limited to a competency category such as leadership.",
        properties: {
          competency_category: {
            type: ["string", "null"],
            enum: ["leadership", "strategic", "behavioral", "technical", "functional", null],
            description: "Only report gaps of this category type, or null for any category.",
          },
        },
      },
      "review.view_team",
      true,
      async (db, c, input, sources) => {
        const people = (await listEmployees(db, c)).filter((p) => p.status === "active" && p.positionId && p.id !== c.employeeId);
        const out = [];
        for (const p of people) {
          const review = await latestFinalizedReview(db, c.orgId, p.id);
          if (!review || review.finalRating! < review.scaleMax * 0.8) continue;
          const gaps = (await positionFit(db, c.orgId, p.positionId!, p.id)).filter(
            (f) => f.currentLevel != null && f.currentLevel < f.requiredLevel && (!input.competency_category || f.category === input.competency_category)
          );
          if (!gaps.length) continue;
          const who = name(p.fullName, p.fullNameAr, c.locale);
          out.push({
            source: sources.add("review", `${who}: ${review.cycleName} rating ${review.finalRating}/${review.scaleMax}`, `/performance/reviews/${review.id}`),
            profile_source: sources.add("employee", who, `/people/${p.id}`),
            employee: who,
            position: name(p.positionTitle ?? "—", p.positionTitleAr, c.locale),
            rating: review.finalRating,
            scale_max: review.scaleMax,
            cycle: review.cycleName,
            gaps: gaps.map((g) => ({ competency: name(g.name, g.nameAr, c.locale), category: g.category, current: g.currentLevel, required: g.requiredLevel })),
          });
        }
        return { employees: out.slice(0, MAX_ROWS) };
      }
    ),
    tool(
      {
        name: "overdue_development_actions",
        description: "Development (IDP) actions that are past their due date and not completed, for the employees the user may see.",
        properties: {},
      },
      "idp.manage",
      false,
      async (db, c, _input, sources) => {
        const visible = await visibleEmployeeIds(db, c);
        const people = new Map((await listEmployees(db, c)).map((p) => [p.id, p]));
        const rows = await db
          .select({ a: developmentActions, employeeId: idps.employeeId })
          .from(developmentActions)
          .innerJoin(idps, eq(idps.id, developmentActions.idpId))
          .where(and(eq(developmentActions.orgId, c.orgId), inArray(idps.status, ["draft", "submitted", "active"])));
        const today = todayISO();
        return {
          today,
          overdue: rows
            .filter((r) => (visible === "all" || visible.includes(r.employeeId)) && overdue({ status: r.a.status as ActionStatus, dueDate: r.a.dueDate }, today))
            .slice(0, MAX_ROWS)
            .map((r) => {
              const p = people.get(r.employeeId);
              const who = p ? name(p.fullName, p.fullNameAr, c.locale) : "—";
              return {
                source: sources.add("development_action", `${who}: ${r.a.title}`, `/development?employee=${r.employeeId}`),
                employee: who,
                action: r.a.title,
                method: r.a.method,
                status: r.a.status,
                progress: r.a.progress,
                due_date: r.a.dueDate,
              };
            }),
        };
      }
    ),
    tool(
      {
        name: "talent_pool_succession_risk",
        description:
          "Succession risk score (0–100, higher is riskier) for each talent pool, with its size, members without an approved successor nomination, and members at high flight risk. The score weights 40% members without a nomination, 35% high flight risk, 25% not ready now.",
        properties: {},
      },
      "succession.view",
      true,
      async (db, c, _input, sources) => ({
        pools: (await poolPipeline(db, c)).map((p) => ({
          source: sources.add("talent_pool", name(p.pool.name, p.pool.nameAr, c.locale), "/talent?tab=pipeline"),
          pool: name(p.pool.name, p.pool.nameAr, c.locale),
          risk_score: p.score,
          approved_members: p.size,
          without_nomination: p.unplaced,
          high_flight_risk: p.highFlight,
          not_ready_now: p.notReadyNow,
        })),
      })
    ),
    tool(
      {
        name: "unaddressed_lna_recommendations",
        description:
          "Learning-needs-analysis items that are not yet acted on: interventions still awaiting a decision, approved individual interventions not yet carried into the employee's development plan, and gaps with no documented root cause.",
        properties: {},
      },
      "lna.manage",
      false,
      async (db, c, _input, sources) => {
        const analyses = await listAnalyses(db, c);
        if (!analyses.length) return { items: [] };
        const ids = analyses.map((a) => a.id);
        const gaps = await db.select().from(lnaGaps).where(inArray(lnaGaps.analysisId, ids));
        const gapIds = gaps.map((g) => g.id);
        const ivs = gapIds.length ? await db.select().from(lnaInterventions).where(inArray(lnaInterventions.gapId, gapIds)) : [];
        const causes = gapIds.length ? await db.select().from(lnaRootCauses).where(inArray(lnaRootCauses.gapId, gapIds)) : [];
        const idpable = new Set(["formal_learning", "coaching", "mentoring", "job_rotation", "stretch_assignment"]);
        const items = [];
        for (const g of gaps.sort((a, b) => b.priorityScore - a.priorityScore)) {
          const a = analyses.find((x) => x.id === g.analysisId)!;
          const src = sources.add("lna_analysis", a.title, `/lna/${a.id}`);
          const gIvs = ivs.filter((i) => i.gapId === g.id);
          const issues: string[] = [];
          if (!causes.some((x) => x.gapId === g.id)) issues.push("no documented root cause");
          for (const i of gIvs) {
            if (i.status === "proposed") issues.push(`${i.type} awaiting decision`);
            if (i.status === "approved" && g.employeeId && idpable.has(i.type) && !i.devActionId) issues.push(`${i.type} approved but not in the IDP`);
          }
          if (!issues.length) continue;
          items.push({ source: src, analysis: a.title, analysis_status: a.status, gap: g.description, priority_score: g.priorityScore, issues });
        }
        return { items: items.slice(0, MAX_ROWS) };
      }
    ),
    tool(
      {
        name: "find_employee",
        description: "Find employees the user may see by (part of) their name. Returns ids for employee_insights.",
        properties: { name: { type: "string", description: "Full or partial name, in English or Arabic." } },
      },
      "org.view",
      false,
      async (db, c, input, sources) => {
        const q = String(input.name ?? "").trim().toLowerCase();
        const people = (await listEmployees(db, c)).filter((p) => q && (p.fullName.toLowerCase().includes(q) || (p.fullNameAr ?? "").includes(String(input.name))));
        return {
          employees: people.slice(0, 10).map((p) => ({
            source: sources.add("employee", name(p.fullName, p.fullNameAr, c.locale), `/people/${p.id}`),
            employee_id: p.id,
            name: name(p.fullName, p.fullNameAr, c.locale),
            position: name(p.positionTitle ?? "—", p.positionTitleAr, c.locale),
            department: name(p.departmentName ?? "—", p.departmentNameAr, c.locale),
          })),
        };
      }
    ),
    tool(
      {
        name: "employee_insights",
        description:
          "For one employee (by id from find_employee): latest finalized rating, competency fit for their position, and TALYX's rule-based recommendations with their evidence. Talent and succession signals are included only when the user is allowed to see them.",
        properties: { employee_id: { type: "string", description: "Employee id returned by find_employee." } },
      },
      "insights.view",
      false,
      async (db, c, input, sources) => {
        const id = String(input.employee_id ?? "");
        const { snapshot, recommendations } = await employeeRecommendations(db, c, id);
        const who = (await listEmployees(db, c)).find((p) => p.id === id);
        const label = who ? name(who.fullName, who.fullNameAr, c.locale) : id;
        return {
          source: sources.add("employee", label, `/people/${id}`),
          employee: label,
          latest_review: snapshot.latestReview,
          competency_gaps: snapshot.competencyGaps.map((g) => ({ competency: g.competencyName, category: g.category, current: g.current, required: g.required })),
          rule_based_recommendations: recommendations.map((r) => ({ type: r.type, severity: r.severity, requires_approval: r.requiresApproval, params: r.params, evidence: r.evidence.map((e) => e.note) })),
        };
      }
    ),
    tool(
      {
        name: "run_report",
        description:
          "Run one of the user's available TALYX reports and return its columns, summary figures and up to 40 rows. Use for distributions, completion, coverage and other aggregate questions not covered by a more specific tool.",
        properties: { key: { type: "string", enum: reportKeys.length ? reportKeys : ["none"], description: "Report key." } },
      },
      "org.view",
      false,
      async (db, c, input, sources) => {
        const key = String(input.key);
        if (!reportKeys.includes(key)) return { error: "This report is not available to you." };
        const r = await runReport(db, c, key);
        const flat = (v: unknown) => (v && typeof v === "object" ? name((v as { en: string }).en, (v as { ar: string | null }).ar, c.locale) : v);
        return {
          source: sources.add("report", key, `/reports?r=${key}`),
          demonstration_data: r.demo,
          scope: r.scope,
          summary: r.summary.map((s) => ({ key: s.key, value: s.value })),
          columns: r.columns.map((col) => col.key),
          rows: r.rows.slice(0, MAX_ROWS).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, flat(v)]))),
          truncated: r.rows.length > MAX_ROWS,
        };
      }
    ),
  ];
  return all.filter((t) => can(ctx, t.permission) && !(t.definition.name === "run_report" && reportKeys.length === 0));
}
