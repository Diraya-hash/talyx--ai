// Priority 4: database-driven reports. Every report is computed from persisted
// records through the same scoped services the screens use, so a manager's
// report only covers their reporting line and HR-only data stays HR-only.

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import type { Executor } from "@/db/client";
import {
  departments,
  developmentActions,
  employees,
  idps,
  lnaAnalyses,
  lnaGaps,
  lnaInterventions,
  lnaRootCauses,
  organizations,
  positions,
  competencies,
  calibrationAdjustments,
} from "@/db/schema";
import { ratingDistribution } from "@/domain/performance";
import { priorityBand } from "@/domain/lna";
import { METHOD_BUCKET, overdue, type ActionStatus, type DevelopmentMethod } from "@/domain/idp";
import { BOX_LABELS, segmentOf } from "@/domain/talent";
import type { Ctx } from "../context";
import { notFound } from "../errors";
import { can, requirePermission, visibleEmployeeIds, type Permission } from "../rbac";
import { goalTree, listCycles, listReviews } from "./performance";
import { learningAnalytics, listPrograms, programEffectiveness } from "./learning";
import { listPools, talentGrid } from "./talent";
import { listMoves, talentSegmentation } from "./talent-intel";
import { successionOverview } from "./succession";
import { idpOverview } from "./idp";
import { todayISO } from "./shared";

export type Bilingual = { en: string; ar: string | null };
export type Cell = string | number | null | Bilingual;
export type ColumnType = "text" | "name" | "number" | "percent" | "date" | "enum";
export type Column = { key: string; type: ColumnType; enum?: string; /** For configured (non-dictionary) columns. */ label?: Bilingual };
export type ReportResult = {
  key: string;
  domain: Domain;
  columns: Column[];
  rows: Record<string, Cell>[];
  /** Headline figures shown above the table. */
  summary: { key: string; value: number | null; type: "number" | "percent"; label?: Bilingual }[];
  generatedAt: string;
  demo: boolean;
  scope: "organization" | "team";
};
export type Domain = "performance" | "lna" | "talent" | "succession" | "development";

const nm = (en: string | null | undefined, ar: string | null | undefined): Bilingual => ({ en: en ?? "—", ar: ar ?? null });
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);

async function latestCycle(db: Executor, ctx: Ctx) {
  const cycles = await listCycles(db, ctx);
  return cycles.find((c) => c.status !== "draft") ?? null;
}

/** Most recent cycle with finalized ratings (an in-review cycle has none yet). */
async function latestRatedCycle(db: Executor, ctx: Ctx) {
  for (const c of await listCycles(db, ctx)) {
    if (c.status === "draft") continue;
    const reviews = await listReviews(db, ctx, c.id);
    if (reviews.some((r) => r.finalRating != null)) return { cycle: c, reviews };
  }
  return null;
}

async function deptIndex(db: Executor, ctx: Ctx) {
  const rows = await db
    .select({ id: employees.id, departmentId: employees.departmentId, dept: departments.name, deptAr: departments.nameAr })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(eq(employees.orgId, ctx.orgId));
  return new Map(rows.map((r) => [r.id, { id: r.departmentId ?? "none", name: nm(r.dept, r.deptAr) }]));
}

type Def = { key: string; domain: Domain; permission: Permission; run: (db: Executor, ctx: Ctx) => Promise<Omit<ReportResult, "key" | "domain" | "generatedAt" | "demo" | "scope">> };

const DEFS: Def[] = [
  // ---------------- Performance ----------------
  {
    key: "performance_distribution",
    domain: "performance",
    permission: "review.view_team",
    run: async (db, ctx) => {
      const rated = await latestRatedCycle(db, ctx);
      if (!rated) return { columns: [], rows: [], summary: [] };
      const { cycle } = rated;
      const reviews = rated.reviews.filter((r) => r.finalRating != null);
      const dist = ratingDistribution(reviews.map((r) => r.finalRating!), cycle.ratingScaleMax);
      return {
        columns: [{ key: "cycle", type: "text" }, { key: "rating", type: "number" }, { key: "count", type: "number" }, { key: "share", type: "percent" }],
        rows: dist.map((d) => ({ cycle: cycle.name, rating: d.rating, count: d.count, share: Math.round(d.share * 100) })),
        summary: [
          { key: "rated", value: reviews.length, type: "number" },
          { key: "mean", value: reviews.length ? Math.round((reviews.reduce((s, r) => s + r.finalRating!, 0) / reviews.length) * 100) / 100 : null, type: "number" },
        ],
      };
    },
  },
  {
    key: "goal_achievement",
    domain: "performance",
    permission: "review.view_team",
    run: async (db, ctx) => {
      const cycles = (await listCycles(db, ctx)).filter((c) => c.status !== "draft");
      const rows: Record<string, Cell>[] = [];
      for (const c of cycles) {
        const tree = await goalTree(db, ctx, c.id);
        for (const level of ["organization", "department", "individual"] as const) {
          const g = tree.filter((x) => x.level === level && x.status !== "cancelled");
          if (!g.length) continue;
          const achieved = g.filter((x) => x.status === "achieved").length;
          const partial = g.filter((x) => x.status === "partially_achieved").length;
          const notAch = g.filter((x) => x.status === "not_achieved").length;
          rows.push({ cycle: c.name, level, goals: g.length, achieved, partially: partial, notAchieved: notAch, open: g.length - achieved - partial - notAch, achievedShare: pct(achieved, g.length) });
        }
      }
      return {
        columns: [{ key: "cycle", type: "text" }, { key: "level", type: "enum", enum: "goalLevel" }, { key: "goals", type: "number" }, { key: "achieved", type: "number" }, { key: "partially", type: "number" }, { key: "notAchieved", type: "number" }, { key: "open", type: "number" }, { key: "achievedShare", type: "percent" }],
        rows,
        summary: [],
      };
    },
  },
  {
    key: "kpi_performance",
    domain: "performance",
    permission: "review.view_team",
    run: async (db, ctx) => {
      const cycle = await latestCycle(db, ctx);
      if (!cycle) return { columns: [], rows: [], summary: [] };
      const tree = await goalTree(db, ctx, cycle.id);
      const names = new Map((await db.select({ id: employees.id, n: employees.fullName, a: employees.fullNameAr }).from(employees).where(eq(employees.orgId, ctx.orgId))).map((e) => [e.id, nm(e.n, e.a)]));
      const rows = tree.flatMap((g) =>
        g.kpis.map((k) => ({
          kpi: k.name,
          goal: g.title,
          owner: k.ownerEmployeeId ? (names.get(k.ownerEmployeeId) ?? null) : null,
          target: k.target,
          actual: k.latestActual,
          unit: k.unit,
          achievement: k.achievement,
        }))
      );
      return {
        columns: [{ key: "kpi", type: "text" }, { key: "goal", type: "text" }, { key: "owner", type: "name" }, { key: "target", type: "number" }, { key: "actual", type: "number" }, { key: "unit", type: "text" }, { key: "achievement", type: "percent" }],
        rows,
        summary: [
          { key: "kpis", value: rows.length, type: "number" },
          { key: "onTarget", value: pct(rows.filter((r) => (r.achievement ?? 0) >= 100).length, rows.length), type: "percent" },
        ],
      };
    },
  },
  {
    key: "review_completion",
    domain: "performance",
    permission: "review.view_team",
    run: async (db, ctx) => {
      const cycle = await latestCycle(db, ctx);
      if (!cycle) return { columns: [], rows: [], summary: [] };
      const reviews = await listReviews(db, ctx, cycle.id);
      const depts = await deptIndex(db, ctx);
      const by = new Map<string, { name: Bilingual; total: number; self: number; manager: number; finalized: number }>();
      for (const r of reviews) {
        const d = depts.get(r.employeeId)!;
        const row = by.get(d.id) ?? { name: d.name, total: 0, self: 0, manager: 0, finalized: 0 };
        row.total++;
        if (r.status !== "not_started") row.self++;
        if (["manager_submitted", "calibrated", "finalized"].includes(r.status)) row.manager++;
        if (r.status === "finalized") row.finalized++;
        by.set(d.id, row);
      }
      const rows = [...by.values()].map((r) => ({ department: r.name, reviews: r.total, selfDone: r.self, managerDone: r.manager, finalized: r.finalized, completion: pct(r.finalized, r.total) }));
      return {
        columns: [{ key: "department", type: "name" }, { key: "reviews", type: "number" }, { key: "selfDone", type: "number" }, { key: "managerDone", type: "number" }, { key: "finalized", type: "number" }, { key: "completion", type: "percent" }],
        rows,
        summary: [{ key: "completion", value: pct(reviews.filter((r) => r.status === "finalized").length, reviews.length), type: "percent" }],
      };
    },
  },
  {
    key: "performance_trends",
    domain: "performance",
    permission: "review.view_team",
    run: async (db, ctx) => {
      const cycles = (await listCycles(db, ctx)).filter((c) => c.status !== "draft").reverse();
      const rows: Record<string, Cell>[] = [];
      for (const c of cycles) {
        const reviews = await listReviews(db, ctx, c.id);
        const rated = reviews.filter((r) => r.finalRating != null);
        const ids = reviews.map((r) => r.id);
        const calib = ids.length ? await db.select({ id: calibrationAdjustments.id }).from(calibrationAdjustments).where(inArray(calibrationAdjustments.reviewId, ids)) : [];
        rows.push({
          cycle: c.name,
          status: c.status,
          reviews: reviews.length,
          mean: rated.length ? Math.round((rated.reduce((s, r) => s + r.finalRating!, 0) / rated.length) * 100) / 100 : null,
          highShare: pct(rated.filter((r) => r.finalRating! >= c.ratingScaleMax * 0.8).length, rated.length),
          lowShare: pct(rated.filter((r) => r.finalRating! <= c.ratingScaleMax * 0.4).length, rated.length),
          calibrations: calib.length,
        });
      }
      return {
        columns: [{ key: "cycle", type: "text" }, { key: "status", type: "enum", enum: "cycleStatus" }, { key: "reviews", type: "number" }, { key: "mean", type: "number" }, { key: "highShare", type: "percent" }, { key: "lowShare", type: "percent" }, { key: "calibrations", type: "number" }],
        rows,
        summary: [],
      };
    },
  },

  // ---------------- LNA ----------------
  {
    key: "capability_gaps",
    domain: "lna",
    permission: "lna.manage_org",
    run: async (db, ctx) => {
      const gaps = await lnaGapRows(db, ctx);
      const by = new Map<string, { competency: Bilingual; gaps: number; headcount: number; max: number; approved: number }>();
      for (const g of gaps) {
        const k = g.competencyId ?? "none";
        const r = by.get(k) ?? { competency: nm(g.competencyName ?? "(no competency)", g.competencyNameAr), gaps: 0, headcount: 0, max: 0, approved: 0 };
        r.gaps++;
        r.headcount += g.affectedHeadcount;
        r.max = Math.max(r.max, g.priorityScore);
        if (g.analysisStatus === "approved") r.approved++;
        by.set(k, r);
      }
      const rows = [...by.values()].sort((a, b) => b.max - a.max).map((r) => ({ competency: r.competency, gaps: r.gaps, headcount: r.headcount, maxPriority: r.max, band: priorityBand(r.max), approvedGaps: r.approved }));
      return {
        columns: [{ key: "competency", type: "name" }, { key: "gaps", type: "number" }, { key: "headcount", type: "number" }, { key: "maxPriority", type: "number" }, { key: "band", type: "enum", enum: "priority" }, { key: "approvedGaps", type: "number" }],
        rows,
        summary: [{ key: "gaps", value: gaps.length, type: "number" }],
      };
    },
  },
  {
    key: "departmental_needs",
    domain: "lna",
    permission: "lna.manage_org",
    run: async (db, ctx) => {
      const rows = await db
        .select({ a: lnaAnalyses, dept: departments.name, deptAr: departments.nameAr })
        .from(lnaAnalyses)
        .leftJoin(departments, eq(departments.id, lnaAnalyses.departmentId))
        .where(and(eq(lnaAnalyses.orgId, ctx.orgId), ne(lnaAnalyses.scope, "individual")))
        .orderBy(desc(lnaAnalyses.createdAt));
      const gaps = await lnaGapRows(db, ctx);
      return {
        columns: [{ key: "analysis", type: "text" }, { key: "department", type: "name" }, { key: "status", type: "enum", enum: "lnaStatus" }, { key: "gaps", type: "number" }, { key: "headcount", type: "number" }, { key: "topNeed", type: "name" }],
        rows: rows.map((r) => {
          const g = gaps.filter((x) => x.analysisId === r.a.id).sort((a, b) => b.priorityScore - a.priorityScore);
          return {
            analysis: r.a.title,
            department: r.a.scope === "organizational" ? nm("Organization", "المنظمة") : nm(r.dept, r.deptAr),
            status: r.a.status,
            gaps: g.length,
            headcount: g.reduce((s, x) => s + x.affectedHeadcount, 0),
            topNeed: g[0] ? nm(g[0].competencyName ?? g[0].description.slice(0, 60), g[0].competencyNameAr) : null,
          };
        }),
        summary: [],
      };
    },
  },
  {
    key: "root_cause_distribution",
    domain: "lna",
    permission: "lna.manage_org",
    run: async (db, ctx) => {
      const causes = await db.select().from(lnaRootCauses).where(eq(lnaRootCauses.orgId, ctx.orgId));
      const by = new Map<string, { n: number; conf: number }>();
      for (const c of causes) {
        const r = by.get(c.category) ?? { n: 0, conf: 0 };
        r.n++;
        r.conf += c.confidence;
        by.set(c.category, r);
      }
      return {
        columns: [{ key: "cause", type: "enum", enum: "rootCause" }, { key: "count", type: "number" }, { key: "share", type: "percent" }, { key: "avgConfidence", type: "percent" }],
        rows: [...by.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => ({ cause: k, count: v.n, share: pct(v.n, causes.length), avgConfidence: Math.round((v.conf / v.n) * 100) })),
        summary: [
          { key: "causes", value: causes.length, type: "number" },
          { key: "barrierShare", value: pct(causes.filter((c) => !["knowledge", "skill", "behavioral"].includes(c.category)).length, causes.length), type: "percent" },
        ],
      };
    },
  },
  {
    key: "intervention_recommendations",
    domain: "lna",
    permission: "lna.manage_org",
    run: async (db, ctx) => {
      const ivs = await db.select().from(lnaInterventions).where(eq(lnaInterventions.orgId, ctx.orgId));
      const by = new Map<string, { proposed: number; approved: number; rejected: number; inIdp: number }>();
      for (const i of ivs) {
        const r = by.get(i.type) ?? { proposed: 0, approved: 0, rejected: 0, inIdp: 0 };
        r[i.status]++;
        if (i.devActionId) r.inIdp++;
        by.set(i.type, r);
      }
      return {
        columns: [{ key: "intervention", type: "enum", enum: "intervention" }, { key: "proposed", type: "number" }, { key: "approved", type: "number" }, { key: "rejected", type: "number" }, { key: "inIdp", type: "number" }],
        rows: [...by.entries()].map(([k, v]) => ({ intervention: k, ...v })),
        summary: [
          { key: "interventions", value: ivs.length, type: "number" },
          { key: "trainingShare", value: pct(ivs.filter((i) => i.type === "formal_learning").length, ivs.length), type: "percent" },
          { key: "unaddressed", value: ivs.filter((i) => i.status === "proposed").length, type: "number" },
        ],
      };
    },
  },
  {
    key: "priority_needs",
    domain: "lna",
    permission: "lna.manage_org",
    run: async (db, ctx) => {
      const gaps = (await lnaGapRows(db, ctx)).sort((a, b) => b.priorityScore - a.priorityScore).slice(0, 25);
      const ivs = gaps.length ? await db.select().from(lnaInterventions).where(inArray(lnaInterventions.gapId, gaps.map((g) => g.id))) : [];
      return {
        columns: [{ key: "need", type: "text" }, { key: "employee", type: "name" }, { key: "gapType", type: "enum", enum: "gapType" }, { key: "priority", type: "number" }, { key: "band", type: "enum", enum: "priority" }, { key: "interventions", type: "number" }, { key: "status", type: "enum", enum: "lnaStatus" }],
        rows: gaps.map((g) => ({
          need: g.description,
          employee: g.employeeName ? nm(g.employeeName, g.employeeNameAr) : null,
          gapType: g.gapType,
          priority: g.priorityScore,
          band: priorityBand(g.priorityScore),
          interventions: ivs.filter((i) => i.gapId === g.id && i.status !== "rejected").length,
          status: g.analysisStatus,
        })),
        summary: [],
      };
    },
  },

  // ---------------- Talent ----------------
  {
    key: "talent_distribution",
    domain: "talent",
    permission: "talent.view",
    run: async (db, ctx) => {
      const seg = await talentSegmentation(db, ctx);
      return {
        columns: [{ key: "department", type: "name" }, { key: "top_talent", type: "number" }, { key: "high_potential", type: "number" }, { key: "high_performer", type: "number" }, { key: "core", type: "number" }, { key: "at_risk", type: "number" }],
        rows: seg.byDepartment.map((d) => ({ department: nm(d.name, d.nameAr), ...d.counts })),
        summary: [{ key: "assessed", value: seg.assessed, type: "number" }],
      };
    },
  },
  {
    key: "ninebox_distribution",
    domain: "talent",
    permission: "talent.view",
    run: async (db, ctx) => {
      const seg = await talentSegmentation(db, ctx);
      return {
        columns: [{ key: "box", type: "number" }, { key: "label", type: "name" }, { key: "segment", type: "enum", enum: "segments" }, { key: "count", type: "number" }, { key: "share", type: "percent" }],
        rows: seg.boxes.map((b) => ({ box: b.box, label: nm(BOX_LABELS[b.box].en, BOX_LABELS[b.box].ar), segment: segmentOf(b.box), count: b.count, share: pct(b.count, seg.assessed) })),
        summary: [{ key: "assessed", value: seg.assessed, type: "number" }],
      };
    },
  },
  {
    key: "pool_composition",
    domain: "talent",
    permission: "talent.view",
    run: async (db, ctx) => {
      const pools = await listPools(db, ctx);
      const grid = await talentGrid(db, ctx);
      const depts = await deptIndex(db, ctx);
      const rows: Record<string, Cell>[] = [];
      for (const p of pools) {
        const approved = p.members.filter((m) => m.status === "approved");
        const deptNames = [...new Set(approved.map((m) => depts.get(m.employeeId)?.name.en ?? "—"))];
        rows.push({
          pool: nm(p.name, p.nameAr),
          approved: approved.length,
          nominated: p.members.filter((m) => m.status === "nominated").length,
          highFlight: approved.filter((m) => grid.placements.find((g) => g.employeeId === m.employeeId)?.flightRisk === "high").length,
          departments: deptNames.join(", "),
        });
      }
      return {
        columns: [{ key: "pool", type: "name" }, { key: "approved", type: "number" }, { key: "nominated", type: "number" }, { key: "highFlight", type: "number" }, { key: "departments", type: "text" }],
        rows,
        summary: [],
      };
    },
  },
  {
    key: "hipo_assessment",
    domain: "talent",
    permission: "talent.view",
    run: async (db, ctx) => {
      const grid = await talentGrid(db, ctx);
      const hipo = grid.placements.filter((p) => p.potentialBand === 3);
      return {
        columns: [{ key: "employee", type: "name" }, { key: "position", type: "name" }, { key: "box", type: "number" }, { key: "performance", type: "number" }, { key: "potential", type: "number" }, { key: "evidenced", type: "number" }, { key: "flightRisk", type: "enum", enum: "risk" }, { key: "decidedAt", type: "date" }],
        rows: hipo.map((p) => ({
          employee: nm(p.fullName, p.fullNameAr),
          position: nm(p.positionTitle, p.positionTitleAr),
          box: p.box,
          performance: p.performanceRating,
          potential: p.potentialScore,
          evidenced: Object.values(p.criteriaEvidence ?? {}).filter((e) => e.trim().length >= 15).length,
          flightRisk: p.flightRisk,
          decidedAt: p.decidedAt ? p.decidedAt.toISOString().slice(0, 10) : null,
        })),
        summary: [{ key: "hipo", value: hipo.length, type: "number" }],
      };
    },
  },
  {
    key: "talent_movement",
    domain: "talent",
    permission: "talent.view",
    run: async (db, ctx) => {
      const moves = await listMoves(db, ctx);
      const pos = new Map((await db.select({ id: positions.id, t: positions.title, a: positions.titleAr }).from(positions).where(eq(positions.orgId, ctx.orgId))).map((p) => [p.id, nm(p.t, p.a)]));
      return {
        columns: [{ key: "employee", type: "name" }, { key: "moveType", type: "enum", enum: "moveType" }, { key: "from", type: "name" }, { key: "to", type: "name" }, { key: "effectiveDate", type: "date" }, { key: "successionHit", type: "text" }],
        rows: moves.map((m) => ({
          employee: nm(m.fullName, m.fullNameAr),
          moveType: m.moveType,
          from: m.fromPositionId ? (pos.get(m.fromPositionId) ?? null) : null,
          to: pos.get(m.toPositionId) ?? null,
          effectiveDate: m.effectiveDate,
          successionHit: m.nominationId ? "✓" : "",
        })),
        summary: [{ key: "moves", value: moves.length, type: "number" }],
      };
    },
  },

  // ---------------- Succession ----------------
  {
    key: "critical_coverage",
    domain: "succession",
    permission: "succession.view",
    run: async (db, ctx) => {
      const o = await successionOverview(db, ctx);
      const crit = o.positions.filter((p) => p.criticality?.isCritical);
      return {
        columns: [{ key: "position", type: "name" }, { key: "criticality", type: "number" }, { key: "readyNow", type: "number" }, { key: "pipeline", type: "number" }, { key: "pending", type: "number" }, { key: "emergency", type: "name" }],
        rows: crit.map((p) => ({
          position: nm(p.position.title, p.position.titleAr),
          criticality: p.criticality!.score,
          readyNow: p.coverage.readyNow,
          pipeline: p.coverage.pipeline,
          pending: p.coverage.pending,
          emergency: p.emergencySuccessor ? nm(p.emergencySuccessor.fullName, p.emergencySuccessor.fullNameAr) : null,
        })),
        summary: [
          { key: "criticalPositions", value: o.summary.criticalPositions, type: "number" },
          { key: "coverageRate", value: o.summary.coverageRate, type: "percent" },
        ],
      };
    },
  },
  {
    key: "successor_readiness",
    domain: "succession",
    permission: "succession.view",
    run: async (db, ctx) => {
      const o = await successionOverview(db, ctx);
      const rows = o.positions.flatMap((p) =>
        p.successors.map((s) => ({
          successor: nm(s.fullName, s.fullNameAr),
          position: nm(p.position.title, p.position.titleAr),
          readiness: s.readiness ? nm(s.readiness.label, s.readiness.labelAr) : null,
          status: s.status,
        }))
      );
      return {
        columns: [{ key: "successor", type: "name" }, { key: "position", type: "name" }, { key: "readiness", type: "name" }, { key: "status", type: "enum", enum: "nominationStatus" }],
        rows,
        summary: o.levels.map((l) => ({ key: `level:${l.code}`, label: nm(l.label, l.labelAr), value: o.positions.flatMap((p) => p.successors).filter((s) => s.status === "approved" && s.readinessLevelId === l.id).length, type: "number" as const })),
      };
    },
  },
  {
    key: "vacancy_risk",
    domain: "succession",
    permission: "succession.view",
    run: async (db, ctx) => {
      const o = await successionOverview(db, ctx);
      const order = { critical: 0, high: 1, medium: 2, low: 3 } as const;
      return {
        columns: [{ key: "position", type: "name" }, { key: "incumbent", type: "name" }, { key: "risk", type: "enum", enum: "risk" }, { key: "reasons", type: "enum", enum: "riskReasons" }, { key: "critical", type: "text" }],
        rows: o.positions
          .filter((p) => p.plan || p.criticality?.isCritical)
          .sort((a, b) => order[a.risk.level] - order[b.risk.level])
          .map((p) => ({
            position: nm(p.position.title, p.position.titleAr),
            incumbent: p.incumbent ? nm(p.incumbent.fullName, p.incumbent.fullNameAr) : null,
            risk: p.risk.level,
            reasons: p.risk.reasons.join(","),
            critical: p.criticality?.isCritical ? "✓" : "",
          })),
        summary: [{ key: "atRisk", value: o.summary.atRisk, type: "number" }],
      };
    },
  },
  {
    key: "positions_without_successors",
    domain: "succession",
    permission: "succession.view",
    run: async (db, ctx) => {
      const o = await successionOverview(db, ctx);
      const none = o.positions.filter((p) => p.coverage.approved === 0);
      return {
        columns: [{ key: "position", type: "name" }, { key: "department", type: "name" }, { key: "incumbent", type: "name" }, { key: "critical", type: "text" }, { key: "hasPlan", type: "text" }, { key: "pending", type: "number" }],
        rows: none
          .sort((a, b) => Number(b.criticality?.isCritical ?? false) - Number(a.criticality?.isCritical ?? false))
          .map((p) => ({
            position: nm(p.position.title, p.position.titleAr),
            department: nm(p.departmentName, p.departmentNameAr),
            incumbent: p.incumbent ? nm(p.incumbent.fullName, p.incumbent.fullNameAr) : null,
            critical: p.criticality?.isCritical ? "✓" : "",
            hasPlan: p.plan ? "✓" : "",
            pending: p.coverage.pending,
          })),
        summary: [
          { key: "withoutSuccessors", value: none.length, type: "number" },
          { key: "criticalWithout", value: none.filter((p) => p.criticality?.isCritical).length, type: "number" },
        ],
      };
    },
  },
  {
    key: "succession_pipeline",
    domain: "succession",
    permission: "succession.view",
    run: async (db, ctx) => {
      const o = await successionOverview(db, ctx);
      const cols: Column[] = [{ key: "position", type: "name" }, ...o.levels.map((l) => ({ key: `level:${l.code}`, type: "number" as const, label: nm(l.label, l.labelAr) }))];
      return {
        columns: cols,
        rows: o.positions
          .filter((p) => p.plan)
          .map((p) => ({
            position: nm(p.position.title, p.position.titleAr),
            ...Object.fromEntries(o.levels.map((l) => [`level:${l.code}`, p.successors.filter((s) => s.status === "approved" && s.readinessLevelId === l.id).length])),
          })),
        summary: [],
      };
    },
  },

  // ---------------- Development ----------------
  {
    key: "idp_completion",
    domain: "development",
    permission: "idp.approve",
    run: async (db, ctx) => {
      const plans = await idpOverview(db, ctx, await visibleEmployeeIds(db, ctx));
      const depts = await deptIndex(db, ctx);
      const by = new Map<string, { name: Bilingual; plans: number; active: number; completed: number; progress: number[]; overdue: number }>();
      for (const p of plans) {
        const d = depts.get(p.employeeId)!;
        const r = by.get(d.id) ?? { name: d.name, plans: 0, active: 0, completed: 0, progress: [], overdue: 0 };
        r.plans++;
        if (p.status === "active") r.active++;
        if (p.status === "completed") r.completed++;
        r.progress.push(p.progress);
        r.overdue += p.overdueCount;
        by.set(d.id, r);
      }
      return {
        columns: [{ key: "department", type: "name" }, { key: "plans", type: "number" }, { key: "active", type: "number" }, { key: "completed", type: "number" }, { key: "avgProgress", type: "percent" }, { key: "overdueActions", type: "number" }],
        rows: [...by.values()].map((r) => ({ department: r.name, plans: r.plans, active: r.active, completed: r.completed, avgProgress: Math.round(r.progress.reduce((a, b) => a + b, 0) / r.progress.length), overdueActions: r.overdue })),
        summary: [
          { key: "plans", value: plans.length, type: "number" },
          { key: "avgProgress", value: plans.length ? Math.round(plans.reduce((s, p) => s + p.progress, 0) / plans.length) : null, type: "percent" },
        ],
      };
    },
  },
  {
    key: "development_actions",
    domain: "development",
    permission: "idp.approve",
    run: async (db, ctx) => {
      const visible = await visibleEmployeeIds(db, ctx);
      const rows = await db
        .select({ a: developmentActions, employeeId: idps.employeeId })
        .from(developmentActions)
        .innerJoin(idps, eq(idps.id, developmentActions.idpId))
        .where(eq(developmentActions.orgId, ctx.orgId));
      const scoped = rows.filter((r) => visible === "all" || visible.includes(r.employeeId));
      const today = todayISO();
      const by = new Map<string, { total: number; completed: number; inProgress: number; overdue: number }>();
      for (const { a } of scoped) {
        const r = by.get(a.method) ?? { total: 0, completed: 0, inProgress: 0, overdue: 0 };
        r.total++;
        if (a.status === "completed") r.completed++;
        if (a.status === "in_progress") r.inProgress++;
        if (overdue({ status: a.status as ActionStatus, dueDate: a.dueDate }, today)) r.overdue++;
        by.set(a.method, r);
      }
      return {
        columns: [{ key: "method", type: "enum", enum: "method" }, { key: "bucket", type: "enum", enum: "bucket" }, { key: "actions", type: "number" }, { key: "completed", type: "number" }, { key: "inProgress", type: "number" }, { key: "overdueActions", type: "number" }],
        rows: [...by.entries()].map(([m, v]) => ({ method: m, bucket: METHOD_BUCKET[m as DevelopmentMethod], actions: v.total, completed: v.completed, inProgress: v.inProgress, overdueActions: v.overdue })),
        summary: [
          { key: "actions", value: scoped.length, type: "number" },
          { key: "overdueActions", value: scoped.filter(({ a }) => overdue({ status: a.status as ActionStatus, dueDate: a.dueDate }, today)).length, type: "number" },
        ],
      };
    },
  },
  {
    key: "learning_participation",
    domain: "development",
    permission: "learning.analytics",
    run: async (db, ctx) => {
      const a = await learningAnalytics(db, ctx);
      return {
        columns: [{ key: "department", type: "name" }, { key: "headcount", type: "number" }, { key: "participants", type: "number" }, { key: "participation", type: "percent" }, { key: "completed", type: "number" }, { key: "hours", type: "number" }],
        rows: a.byDepartment.map((d) => ({ department: nm(d.name, d.nameAr), headcount: d.headcount, participants: d.participants, participation: d.participationRate, completed: d.completed, hours: d.hours })),
        summary: [
          { key: "participation", value: pct(a.participants, a.headcount), type: "percent" },
          { key: "completionRate", value: a.completionRate, type: "percent" },
          { key: "hours", value: a.hours, type: "number" },
        ],
      };
    },
  },
  {
    key: "development_effectiveness",
    domain: "development",
    permission: "learning.analytics",
    run: async (db, ctx) => {
      const programs = await listPrograms(db, ctx);
      const effs = await Promise.all(programs.map((p) => programEffectiveness(db, ctx, p.id)));
      const plans = (await idpOverview(db, ctx, await visibleEmployeeIds(db, ctx))).filter((p) => p.effectivenessRating != null);
      return {
        columns: [{ key: "program", type: "name" }, { key: "completed", type: "number" }, { key: "completionRate", type: "percent" }, { key: "reaction", type: "number" }, { key: "learningGain", type: "number" }, { key: "behaviour", type: "number" }, { key: "uplift", type: "number" }],
        rows: effs.map((e) => ({
          program: nm(e.program.title, e.program.titleAr),
          completed: e.completed,
          completionRate: e.completionRate,
          reaction: e.reaction.mean,
          learningGain: e.learningGain.mean,
          behaviour: e.behaviour.mean,
          uplift: e.competencyUplift.mean,
        })),
        summary: [
          { key: "evaluatedPlans", value: plans.length, type: "number" },
          { key: "planEffectiveness", value: plans.length ? Math.round((plans.reduce((s, p) => s + p.effectivenessRating!, 0) / plans.length) * 100) / 100 : null, type: "number" },
        ],
      };
    },
  },
];

/** All LNA gaps with their analysis status, competency and employee names. */
async function lnaGapRows(db: Executor, ctx: Ctx) {
  const rows = await db
    .select({ g: lnaGaps, analysisStatus: lnaAnalyses.status, competencyName: competencies.name, competencyNameAr: competencies.nameAr, employeeName: employees.fullName, employeeNameAr: employees.fullNameAr })
    .from(lnaGaps)
    .innerJoin(lnaAnalyses, eq(lnaAnalyses.id, lnaGaps.analysisId))
    .leftJoin(competencies, eq(competencies.id, lnaGaps.competencyId))
    .leftJoin(employees, eq(employees.id, lnaGaps.employeeId))
    .where(and(eq(lnaGaps.orgId, ctx.orgId), ne(lnaAnalyses.status, "archived")))
    .orderBy(asc(lnaGaps.createdAt));
  return rows.map((r) => ({ ...r.g, analysisStatus: r.analysisStatus, competencyName: r.competencyName, competencyNameAr: r.competencyNameAr, employeeName: r.employeeName, employeeNameAr: r.employeeNameAr }));
}

export const REPORT_KEYS = DEFS.map((d) => d.key);

/** Reports the caller may run, grouped by domain. */
export function reportCatalog(ctx: Ctx) {
  return DEFS.filter((d) => can(ctx, d.permission)).map((d) => ({ key: d.key, domain: d.domain }));
}

export async function runReport(db: Executor, ctx: Ctx, key: string): Promise<ReportResult> {
  const def = DEFS.find((d) => d.key === key);
  if (!def) throw notFound("Report");
  requirePermission(ctx, def.permission);
  const [org] = await db.select({ isDemo: organizations.isDemo }).from(organizations).where(eq(organizations.id, ctx.orgId));
  const result = await def.run(db, ctx);
  return {
    ...result,
    key,
    domain: def.domain,
    generatedAt: new Date().toISOString(),
    demo: org?.isDemo ?? false,
    scope: ctx.role === "admin" || ctx.role === "hrbp" ? "organization" : "team",
  };
}

/** CSV with a header row; bilingual names exported in English with Arabic alongside. */
export function toCsv(r: ReportResult): string {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = r.columns.flatMap((c) => (c.type === "name" ? [c.key, `${c.key}_ar`] : [c.key]));
  const lines = r.rows.map((row) =>
    r.columns
      .flatMap((c) => {
        const v = row[c.key];
        if (c.type === "name") return v && typeof v === "object" ? [v.en, v.ar ?? ""] : [v ?? "", ""];
        return [v && typeof v === "object" ? v.en : v];
      })
      .map(esc)
      .join(",")
  );
  const meta = `# ${r.key} | generated ${r.generatedAt} | ${r.demo ? "DEMONSTRATION DATA" : "live data"} | scope ${r.scope}`;
  return [meta, header.join(","), ...lines].join("\n") + "\n";
}

