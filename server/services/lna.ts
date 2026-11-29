// Domain B: Learning needs analysis (organizational, departmental, individual).

import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import {
  competencies,
  departments,
  developmentActions,
  employees,
  goals,
  idpObjectives,
  kpiMeasurements,
  kpis,
  learningPrograms,
  lnaAnalyses,
  lnaGaps,
  lnaInterventions,
  lnaRootCauses,
  positionCompetencies,
  type EvidenceRef,
} from "@/db/schema";
import {
  consolidateGaps,
  INTERVENTIONS_BY_CAUSE,
  priorityBand,
  priorityScore,
  suggestInterventions,
  type InterventionType,
  type RootCause,
} from "@/domain/lna";
import { DomainError, kpiAchievement } from "@/domain/performance";
import type { DevelopmentMethod } from "@/domain/idp";
import { audit } from "../audit";
import type { Ctx } from "../context";
import { conflict, forbidden } from "../errors";
import { assertEmployeeAccess, assertNotSelfApproval, can, requirePermission, visibleEmployeeIds } from "../rbac";
import { ensureWorkingIdp } from "./idp";
import { latestFinalizedReview } from "./performance";
import { assertRefs, first, getOrgEmployee, latestCompetencyLevels, positionFit } from "./shared";

const uuid = z.string().uuid();

export const analysisInput = z.object({
  scope: z.enum(["organizational", "departmental", "individual"]),
  title: z.string().trim().min(3).max(200),
  departmentId: uuid.optional().nullable(),
  employeeId: uuid.optional().nullable(),
  cycleId: uuid.optional().nullable(),
  strategicContext: z.string().trim().max(4000).optional().nullable(),
});

async function loadAnalysis(db: Executor, ctx: Ctx, id: string) {
  const a = first(await db.select().from(lnaAnalyses).where(and(eq(lnaAnalyses.id, id), eq(lnaAnalyses.orgId, ctx.orgId))), "Analysis");
  if (a.scope === "individual") await assertEmployeeAccess(db, ctx, a.employeeId!);
  else if (!can(ctx, "lna.manage_org")) {
    // Managers may read their own department's analysis.
    const me = ctx.employeeId ? await getOrgEmployee(db, ctx, ctx.employeeId) : null;
    if (!(a.scope === "departmental" && ctx.role === "manager" && me?.departmentId === a.departmentId)) throw forbidden();
  }
  return a;
}

function assertEditable(a: { status: string }) {
  if (a.status === "approved" || a.status === "archived") throw conflict("Approved analyses are read-only.");
}

export async function createAnalysis(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "lna.manage");
  const input = analysisInput.parse(raw);
  if (input.scope === "individual") {
    if (!input.employeeId) throw new DomainError("employee_required", "Individual analyses need an employee.");
    await assertEmployeeAccess(db, ctx, input.employeeId, { allowSelf: false });
    input.departmentId = (await getOrgEmployee(db, ctx, input.employeeId)).departmentId;
  } else {
    requirePermission(ctx, "lna.manage_org");
    if (input.scope === "departmental" && !input.departmentId) {
      throw new DomainError("department_required", "Departmental analyses need a department.");
    }
    if (input.scope === "organizational") input.departmentId = null;
    input.employeeId = null;
  }
  await assertRefs(db, ctx, { department: input.departmentId, cycle: input.cycleId });
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(lnaAnalyses).values({ ...input, orgId: ctx.orgId, createdBy: ctx.userId }).returning();
    await audit(tx, ctx, { action: "lna.create", entityType: "lna_analysis", entityId: row.id, after: row });
    return row;
  });
}

export async function listAnalyses(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "lna.manage");
  const rows = await db
    .select({ a: lnaAnalyses, employeeName: employees.fullName, employeeNameAr: employees.fullNameAr, departmentName: departments.name, departmentNameAr: departments.nameAr })
    .from(lnaAnalyses)
    .leftJoin(employees, eq(employees.id, lnaAnalyses.employeeId))
    .leftJoin(departments, eq(departments.id, lnaAnalyses.departmentId))
    .where(eq(lnaAnalyses.orgId, ctx.orgId))
    .orderBy(desc(lnaAnalyses.createdAt));
  if (can(ctx, "lna.manage_org")) return rows.map((r) => ({ ...r.a, ...pick(r) }));
  const visible = await visibleEmployeeIds(db, ctx);
  const me = ctx.employeeId ? await getOrgEmployee(db, ctx, ctx.employeeId) : null;
  return rows
    .filter((r) =>
      r.a.scope === "individual"
        ? visible !== "all" && visible.includes(r.a.employeeId!)
        : r.a.scope === "departmental" && r.a.departmentId === me?.departmentId
    )
    .map((r) => ({ ...r.a, ...pick(r) }));
}

function pick(r: { employeeName: string | null; employeeNameAr: string | null; departmentName: string | null; departmentNameAr: string | null }) {
  return { employeeName: r.employeeName, employeeNameAr: r.employeeNameAr, departmentName: r.departmentName, departmentNameAr: r.departmentNameAr };
}

export async function getAnalysis(db: Executor, ctx: Ctx, id: string) {
  const analysis = await loadAnalysis(db, ctx, id);
  const gaps = await db
    .select({
      gap: lnaGaps,
      competencyName: competencies.name,
      competencyNameAr: competencies.nameAr,
      employeeName: employees.fullName,
      employeeNameAr: employees.fullNameAr,
    })
    .from(lnaGaps)
    .leftJoin(competencies, eq(competencies.id, lnaGaps.competencyId))
    .leftJoin(employees, eq(employees.id, lnaGaps.employeeId))
    .where(eq(lnaGaps.analysisId, id))
    .orderBy(desc(lnaGaps.priorityScore));
  const gapIds = gaps.map((g) => g.gap.id);
  const causes = gapIds.length ? await db.select().from(lnaRootCauses).where(inArray(lnaRootCauses.gapId, gapIds)) : [];
  const interventions = gapIds.length
    ? await db
        .select({ i: lnaInterventions, programTitle: learningPrograms.title, programTitleAr: learningPrograms.titleAr })
        .from(lnaInterventions)
        .leftJoin(learningPrograms, eq(learningPrograms.id, lnaInterventions.learningProgramId))
        .where(inArray(lnaInterventions.gapId, gapIds))
    : [];
  const enriched = gaps.map((g) => {
    const gapCauses = causes.filter((c) => c.gapId === g.gap.id);
    return {
      ...g.gap,
      competencyName: g.competencyName,
      competencyNameAr: g.competencyNameAr,
      employeeName: g.employeeName,
      employeeNameAr: g.employeeNameAr,
      band: priorityBand(g.gap.priorityScore),
      causes: gapCauses,
      interventions: interventions.filter((i) => i.i.gapId === g.gap.id).map((i) => ({ ...i.i, programTitle: i.programTitle, programTitleAr: i.programTitleAr })),
      suggestion: suggestInterventions(gapCauses.map((c) => ({ category: c.category as RootCause, confidence: c.confidence }))),
    };
  });
  const causeSummary: Record<string, number> = {};
  for (const c of causes) causeSummary[c.category] = (causeSummary[c.category] ?? 0) + 1;
  return {
    analysis,
    gaps: enriched,
    consolidated: consolidateGaps(enriched).map((c) => ({
      ...c,
      competencyName: enriched.find((g) => g.competencyId === c.competencyId)?.competencyName ?? null,
      competencyNameAr: enriched.find((g) => g.competencyId === c.competencyId)?.competencyNameAr ?? null,
    })),
    causeSummary,
    trainingShare: interventions.length
      ? Math.round((interventions.filter((i) => i.i.type === "formal_learning").length / interventions.length) * 100)
      : null,
  };
}

/**
 * Derive gaps from data already in TALYX. Each gap carries evidence pointers.
 * Impact and urgency start at a neutral 3 and must be confirmed by the analyst
 * (updateGap) — the system does not invent business impact.
 *
 * - individual: position requirements vs latest assessments; low finalized
 *   rating; KPIs below 80% of target.
 * - departmental / organizational: per competency, how many people in scope
 *   are below their position's required level.
 */
export async function generateGaps(db: DB, ctx: Ctx, analysisId: string) {
  const analysis = await loadAnalysis(db, ctx, analysisId);
  assertEditable(analysis);
  type NewGap = typeof lnaGaps.$inferInsert;
  const out: NewGap[] = [];
  const base = { orgId: ctx.orgId, analysisId, businessImpact: 3, urgency: 3 };

  if (analysis.scope === "individual") {
    const emp = await getOrgEmployee(db, ctx, analysis.employeeId!);
    if (emp.positionId) {
      for (const f of await positionFit(db, ctx.orgId, emp.positionId, emp.id)) {
        if (f.currentLevel == null || f.currentLevel >= f.requiredLevel) continue;
        out.push({
          ...base,
          employeeId: emp.id,
          competencyId: f.competencyId,
          gapType: "competency",
          source: "competency_assessment",
          description: `${f.name}: assessed at ${f.currentLevel}, position requires ${f.requiredLevel}.`,
          currentLevel: f.currentLevel,
          requiredLevel: f.requiredLevel,
          priorityScore: priorityScore({ currentLevel: f.currentLevel, requiredLevel: f.requiredLevel, businessImpact: 3, urgency: 3, affectedHeadcount: 1 }),
          evidence: [{ kind: "competency_assessment", id: f.assessmentId!, note: `Latest ${f.name} assessment: level ${f.currentLevel}` }],
        });
      }
    }
    const review = await latestFinalizedReview(db, ctx.orgId, emp.id);
    if (review && review.finalRating! <= review.scaleMax * 0.6) {
      out.push({
        ...base,
        employeeId: emp.id,
        gapType: "performance",
        source: "performance_review",
        description: `Overall performance rated ${review.finalRating} of ${review.scaleMax} in ${review.cycleName}.`,
        priorityScore: priorityScore({ businessImpact: 3, urgency: 3, affectedHeadcount: 1 }),
        evidence: [{ kind: "review", id: review.id, note: `Finalized rating ${review.finalRating}/${review.scaleMax}` }],
      });
    }
    const empKpis = await db
      .select({ k: kpis })
      .from(kpis)
      .innerJoin(goals, eq(goals.id, kpis.goalId))
      .where(and(eq(kpis.orgId, ctx.orgId), eq(goals.employeeId, emp.id)));
    for (const { k } of empKpis) {
      const [m] = await db.select().from(kpiMeasurements).where(eq(kpiMeasurements.kpiId, k.id)).orderBy(desc(kpiMeasurements.periodStart)).limit(1);
      if (!m) continue;
      const ach = kpiAchievement({ actual: m.actual, target: k.target, baseline: k.baseline, direction: k.direction });
      if (ach >= 80) continue;
      out.push({
        ...base,
        employeeId: emp.id,
        gapType: "performance",
        source: "kpi_shortfall",
        description: `${k.name}: ${m.actual} ${k.unit} against a target of ${k.target} ${k.unit} (${Math.round(ach)}% achieved).`,
        priorityScore: priorityScore({ businessImpact: 3, urgency: 3, affectedHeadcount: 1 }),
        evidence: [
          { kind: "kpi", id: k.id, note: `${k.name} target ${k.target} ${k.unit}` },
          { kind: "kpi_measurement", id: m.id, note: `Actual ${m.actual} for ${m.periodStart}–${m.periodEnd}` },
        ],
      });
    }
  } else {
    const scopeEmployees = await db
      .select({ id: employees.id, positionId: employees.positionId })
      .from(employees)
      .where(
        and(
          eq(employees.orgId, ctx.orgId),
          eq(employees.status, "active"),
          ...(analysis.scope === "departmental" ? [eq(employees.departmentId, analysis.departmentId!)] : [])
        )
      );
    const reqs = await db.select().from(positionCompetencies).where(eq(positionCompetencies.orgId, ctx.orgId));
    const compNames = new Map((await db.select({ id: competencies.id, name: competencies.name }).from(competencies).where(eq(competencies.orgId, ctx.orgId))).map((c) => [c.id, c.name]));
    const agg = new Map<string, { below: number; required: number[]; current: number[]; evidence: EvidenceRef[] }>();
    for (const e of scopeEmployees) {
      if (!e.positionId) continue;
      const levels = await latestCompetencyLevels(db, ctx.orgId, e.id);
      for (const r of reqs.filter((r) => r.positionId === e.positionId)) {
        const l = levels.get(r.competencyId);
        if (!l || l.level >= r.requiredLevel) continue;
        const a = agg.get(r.competencyId) ?? { below: 0, required: [], current: [], evidence: [] };
        a.below++;
        a.required.push(r.requiredLevel);
        a.current.push(l.level);
        if (a.evidence.length < 10) a.evidence.push({ kind: "competency_assessment", id: l.id, note: `Level ${l.level} vs ${r.requiredLevel} required` });
        agg.set(r.competencyId, a);
      }
    }
    for (const [competencyId, a] of agg) {
      const mean = (xs: number[]) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
      const cur = mean(a.current);
      const req = mean(a.required);
      out.push({
        ...base,
        competencyId,
        gapType: "skill",
        source: "competency_assessment",
        description: `${compNames.get(competencyId)}: ${a.below} of ${scopeEmployees.length} people below their position's required level (mean ${cur} vs ${req}).`,
        currentLevel: cur,
        requiredLevel: req,
        affectedHeadcount: a.below,
        priorityScore: priorityScore({ currentLevel: cur, requiredLevel: req, businessImpact: 3, urgency: 3, affectedHeadcount: a.below }),
        evidence: a.evidence,
      });
    }
  }

  return db.transaction(async (tx) => {
    // Regeneration replaces only auto-derived gaps that have no analysis attached yet.
    const existing = await tx.select({ id: lnaGaps.id, source: lnaGaps.source }).from(lnaGaps).where(eq(lnaGaps.analysisId, analysisId));
    const autoIds = existing.filter((g) => g.source !== "manual" && g.source !== "strategic_plan").map((g) => g.id);
    const touched = autoIds.length
      ? new Set([
          ...(await tx.select({ id: lnaRootCauses.gapId }).from(lnaRootCauses).where(inArray(lnaRootCauses.gapId, autoIds))).map((r) => r.id),
          ...(await tx.select({ id: lnaInterventions.gapId }).from(lnaInterventions).where(inArray(lnaInterventions.gapId, autoIds))).map((r) => r.id),
        ])
      : new Set<string>();
    const removable = autoIds.filter((id) => !touched.has(id));
    if (removable.length) await tx.delete(lnaGaps).where(inArray(lnaGaps.id, removable));
    const kept = await tx.select().from(lnaGaps).where(eq(lnaGaps.analysisId, analysisId));
    const fresh = out.filter(
      (g) => !kept.some((k) => k.source === g.source && k.competencyId === (g.competencyId ?? null) && k.description === g.description)
    );
    const inserted = fresh.length ? await tx.insert(lnaGaps).values(fresh).returning() : [];
    await audit(tx, ctx, { action: "lna.generate_gaps", entityType: "lna_analysis", entityId: analysisId, after: { inserted: inserted.length, removed: removable.length } });
    return inserted;
  });
}

export const manualGapInput = z.object({
  gapType: z.enum(["performance", "competency", "skill", "strategic_capability", "future_capability"]),
  source: z.enum(["strategic_plan", "manager_input", "manual"]).default("manual"),
  description: z.string().trim().min(10).max(2000),
  competencyId: uuid.optional().nullable(),
  employeeId: uuid.optional().nullable(),
  currentLevel: z.number().min(1).max(5).optional().nullable(),
  requiredLevel: z.number().min(1).max(5).optional().nullable(),
  affectedHeadcount: z.number().int().min(1).max(1_000_000).default(1),
  businessImpact: z.number().int().min(1).max(5),
  urgency: z.number().int().min(1).max(5),
  evidenceNote: z.string().trim().min(10).max(2000),
});

/** Strategic and future-capability gaps come from analysts, with a documented basis. */
export async function addGap(db: DB, ctx: Ctx, analysisId: string, raw: unknown) {
  const analysis = await loadAnalysis(db, ctx, analysisId);
  assertEditable(analysis);
  const input = manualGapInput.parse(raw);
  const employeeId = analysis.scope === "individual" ? analysis.employeeId : (input.employeeId ?? null);
  if (employeeId) await getOrgEmployee(db, ctx, employeeId);
  await assertRefs(db, ctx, { competency: input.competencyId });
  const score = priorityScore(input);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(lnaGaps)
      .values({
        orgId: ctx.orgId,
        analysisId,
        employeeId,
        competencyId: input.competencyId ?? null,
        gapType: input.gapType,
        source: input.source,
        description: input.description,
        currentLevel: input.currentLevel ?? null,
        requiredLevel: input.requiredLevel ?? null,
        affectedHeadcount: input.affectedHeadcount,
        businessImpact: input.businessImpact,
        urgency: input.urgency,
        priorityScore: score,
        evidence: [{ kind: "lna_gap", id: analysisId, note: input.evidenceNote }],
      })
      .returning();
    await audit(tx, ctx, { action: "lna.gap.add", entityType: "lna_gap", entityId: row.id, after: row });
    return row;
  });
}

async function loadGap(db: Executor, ctx: Ctx, gapId: string) {
  const gap = first(await db.select().from(lnaGaps).where(and(eq(lnaGaps.id, gapId), eq(lnaGaps.orgId, ctx.orgId))), "Gap");
  const analysis = await loadAnalysis(db, ctx, gap.analysisId);
  return { gap, analysis };
}

export const gapRatingInput = z.object({
  businessImpact: z.number().int().min(1).max(5),
  urgency: z.number().int().min(1).max(5),
  affectedHeadcount: z.number().int().min(1).optional(),
});

export async function rateGap(db: DB, ctx: Ctx, gapId: string, raw: unknown) {
  const input = gapRatingInput.parse(raw);
  const { gap, analysis } = await loadGap(db, ctx, gapId);
  assertEditable(analysis);
  const next = { ...gap, ...input };
  const score = priorityScore(next);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(lnaGaps).set({ ...input, priorityScore: score }).where(eq(lnaGaps.id, gapId)).returning();
    await audit(tx, ctx, {
      action: "lna.gap.rate",
      entityType: "lna_gap",
      entityId: gapId,
      before: { businessImpact: gap.businessImpact, urgency: gap.urgency, priorityScore: gap.priorityScore },
      after: { ...input, priorityScore: score },
    });
    return row;
  });
}

export const rootCauseInput = z.object({
  category: z.enum(["knowledge", "skill", "behavioral", "process", "technology", "organizational", "resource"]),
  confidence: z.number().min(0).max(1),
  evidence: z.string().trim().min(10).max(2000),
});

export async function addRootCause(db: DB, ctx: Ctx, gapId: string, raw: unknown) {
  const input = rootCauseInput.parse(raw);
  const { analysis } = await loadGap(db, ctx, gapId);
  assertEditable(analysis);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(lnaRootCauses).values({ ...input, gapId, orgId: ctx.orgId, createdBy: ctx.userId }).returning();
    await audit(tx, ctx, { action: "lna.root_cause.add", entityType: "lna_gap", entityId: gapId, after: row });
    return row;
  });
}

export const interventionInput = z.object({
  type: z.enum([
    "formal_learning",
    "coaching",
    "mentoring",
    "job_rotation",
    "stretch_assignment",
    "process_improvement",
    "technology_enablement",
    "organizational_intervention",
  ]),
  rationale: z.string().trim().min(10).max(2000),
  learningProgramId: uuid.optional().nullable(),
});

/**
 * Propose an intervention for a gap. Guardrails:
 * - a root cause must be documented first;
 * - the intervention must address one of the documented causes
 *   (e.g. formal learning needs a knowledge or skill cause).
 */
export async function proposeIntervention(db: DB, ctx: Ctx, gapId: string, raw: unknown) {
  const input = interventionInput.parse(raw);
  const { analysis } = await loadGap(db, ctx, gapId);
  assertEditable(analysis);
  const causes = await db.select().from(lnaRootCauses).where(eq(lnaRootCauses.gapId, gapId));
  if (causes.length === 0) throw new DomainError("root_cause_required", "Document at least one root cause before choosing an intervention.");
  const addresses = causes.filter((c) => INTERVENTIONS_BY_CAUSE[c.category as RootCause].includes(input.type as InterventionType));
  if (addresses.length === 0) {
    throw new DomainError(
      "intervention_mismatch",
      `A ${input.type.replace(/_/g, " ")} intervention does not address any documented cause (${causes.map((c) => c.category).join(", ")}).`
    );
  }
  if (input.learningProgramId) {
    first(await db.select({ id: learningPrograms.id }).from(learningPrograms).where(and(eq(learningPrograms.id, input.learningProgramId), eq(learningPrograms.orgId, ctx.orgId))), "Learning program");
  }
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(lnaInterventions).values({ ...input, gapId, orgId: ctx.orgId }).returning();
    await audit(tx, ctx, { action: "lna.intervention.propose", entityType: "lna_gap", entityId: gapId, after: row });
    return row;
  });
}

export async function decideIntervention(db: DB, ctx: Ctx, interventionId: string, raw: unknown) {
  requirePermission(ctx, "lna.approve");
  const { decision } = z.object({ decision: z.enum(["approved", "rejected"]) }).parse(raw);
  const iv = first(await db.select().from(lnaInterventions).where(and(eq(lnaInterventions.id, interventionId), eq(lnaInterventions.orgId, ctx.orgId))), "Intervention");
  await loadGap(db, ctx, iv.gapId);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(lnaInterventions).set({ status: decision, decidedBy: ctx.userId }).where(eq(lnaInterventions.id, interventionId)).returning();
    await audit(tx, ctx, { action: `lna.intervention.${decision}`, entityType: "lna_intervention", entityId: interventionId, before: { status: iv.status }, after: { status: decision } });
    return row;
  });
}

export async function submitAnalysis(db: DB, ctx: Ctx, analysisId: string) {
  const a = await loadAnalysis(db, ctx, analysisId);
  if (a.status !== "draft") throw conflict("Only draft analyses can be submitted.");
  const gaps = await db.select({ id: lnaGaps.id }).from(lnaGaps).where(eq(lnaGaps.analysisId, analysisId));
  if (gaps.length === 0) throw new DomainError("no_gaps", "An analysis needs at least one gap before review.");
  return setAnalysisStatus(db, ctx, a, "in_review");
}

export async function approveAnalysis(db: DB, ctx: Ctx, analysisId: string) {
  requirePermission(ctx, "lna.approve");
  const a = await loadAnalysis(db, ctx, analysisId);
  if (a.status !== "in_review") throw conflict("Only analyses in review can be approved.");
  assertNotSelfApproval(ctx, a.createdBy);
  return setAnalysisStatus(db, ctx, a, "approved");
}

async function setAnalysisStatus(db: DB, ctx: Ctx, a: typeof lnaAnalyses.$inferSelect, status: "in_review" | "approved") {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(lnaAnalyses)
      .set(status === "approved" ? { status, approvedBy: ctx.userId, approvedAt: new Date() } : { status })
      .where(eq(lnaAnalyses.id, a.id))
      .returning();
    await audit(tx, ctx, { action: `lna.${status}`, entityType: "lna_analysis", entityId: a.id, before: { status: a.status }, after: { status } });
    return row;
  });
}

const IDP_METHOD: Partial<Record<InterventionType, DevelopmentMethod>> = {
  formal_learning: "formal_learning",
  coaching: "coaching",
  mentoring: "mentoring",
  job_rotation: "job_rotation",
  stretch_assignment: "stretch_assignment",
};

/**
 * Carry an approved individual intervention into the employee's IDP as an
 * objective + action (LNA → IDP link). Process, technology and organisational
 * interventions are not individual development and are rejected here.
 */
export async function carryInterventionToIdp(db: DB, ctx: Ctx, interventionId: string, raw: unknown) {
  const input = z
    .object({ ownerEmployeeId: uuid.optional().nullable(), startDate: z.string().date(), dueDate: z.string().date(), successCriteria: z.string().trim().min(10).max(1000) })
    .parse(raw);
  const iv = first(await db.select().from(lnaInterventions).where(and(eq(lnaInterventions.id, interventionId), eq(lnaInterventions.orgId, ctx.orgId))), "Intervention");
  const { gap } = await loadGap(db, ctx, iv.gapId);
  if (iv.status !== "approved") throw conflict("Only approved interventions can be added to an IDP.");
  if (iv.devActionId) throw conflict("This intervention is already in an IDP.");
  if (!gap.employeeId) throw new DomainError("not_individual", "Only gaps for a named employee can be carried into an IDP.");
  const method = IDP_METHOD[iv.type as InterventionType];
  if (!method) throw new DomainError("not_individual", "Process, technology and organisational interventions are owned outside the IDP.");
  await assertEmployeeAccess(db, ctx, gap.employeeId);
  await assertRefs(db, ctx, { employee: input.ownerEmployeeId });
  if (input.dueDate < input.startDate) throw new DomainError("invalid_action", "The due date cannot be before the start date.");

  return db.transaction(async (tx) => {
    const idp = await ensureWorkingIdp(tx, ctx, gap.employeeId!);
    const [objective] = await tx
      .insert(idpObjectives)
      .values({
        orgId: ctx.orgId,
        idpId: idp.id,
        title: gap.description,
        competencyId: gap.competencyId,
        source: "lna",
        sourceRef: gap.id,
        currentLevel: gap.currentLevel != null ? Math.round(gap.currentLevel) : null,
        targetLevel: gap.requiredLevel != null ? Math.round(gap.requiredLevel) : null,
      })
      .returning();
    const [action] = await tx
      .insert(developmentActions)
      .values({
        orgId: ctx.orgId,
        idpId: idp.id,
        objectiveId: objective.id,
        title: iv.type.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
        description: iv.rationale,
        method,
        ownerEmployeeId: input.ownerEmployeeId ?? gap.employeeId,
        learningProgramId: iv.learningProgramId,
        startDate: input.startDate,
        dueDate: input.dueDate,
        successCriteria: input.successCriteria,
      })
      .returning();
    await tx.update(lnaInterventions).set({ devActionId: action.id }).where(eq(lnaInterventions.id, iv.id));
    await audit(tx, ctx, { action: "lna.intervention.to_idp", entityType: "lna_intervention", entityId: iv.id, after: { idpId: idp.id, actionId: action.id } });
    return { idpId: idp.id, objective, action };
  });
}

/** Organization-wide learning priorities from approved analyses. */
export async function learningPriorities(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "lna.manage_org");
  const rows = await db
    .select({ gap: lnaGaps, competencyName: competencies.name, competencyNameAr: competencies.nameAr })
    .from(lnaGaps)
    .innerJoin(lnaAnalyses, eq(lnaAnalyses.id, lnaGaps.analysisId))
    .leftJoin(competencies, eq(competencies.id, lnaGaps.competencyId))
    .where(and(eq(lnaGaps.orgId, ctx.orgId), eq(lnaAnalyses.status, "approved")))
    .orderBy(desc(lnaGaps.priorityScore), asc(lnaGaps.createdAt));
  const consolidated = consolidateGaps(rows.map((r) => r.gap));
  const programs = await db
    .select({ id: learningPrograms.id, title: learningPrograms.title, titleAr: learningPrograms.titleAr, competencyId: learningPrograms.competencyId })
    .from(learningPrograms)
    .where(and(eq(learningPrograms.orgId, ctx.orgId), eq(learningPrograms.isActive, true)));
  return consolidated.map((c) => {
    const r = rows.find((x) => x.gap.competencyId === c.competencyId);
    return {
      ...c,
      competencyName: r?.competencyName ?? null,
      competencyNameAr: r?.competencyNameAr ?? null,
      band: priorityBand(c.maxPriority),
      /** Catalogue programs that develop this competency (candidates, not prescriptions). */
      programs: programs.filter((p) => c.competencyId && p.competencyId === c.competencyId),
    };
  });
}

export async function listLearningPrograms(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.view");
  return db.select().from(learningPrograms).where(and(eq(learningPrograms.orgId, ctx.orgId), eq(learningPrograms.isActive, true))).orderBy(asc(learningPrograms.title));
}

