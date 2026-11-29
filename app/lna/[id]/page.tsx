import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { fmt, formatNumber, loc } from "@/lib/i18n";
import { ROOT_CAUSES } from "@/domain/lna";
import { can, pageContext, tryRead } from "@/server/page";
import * as lna from "@/server/services/lna";
import { listCompetencies } from "@/server/services/org";

const INTERVENTIONS = [
  "formal_learning",
  "coaching",
  "mentoring",
  "job_rotation",
  "stretch_assignment",
  "process_improvement",
  "technology_enablement",
  "organizational_intervention",
] as const;

export default async function LnaDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { ctx, db, t, locale } = await pageContext();
  const data = await tryRead(() => lna.getAnalysis(db, ctx, params.id));
  if (!data) notFound();
  const [programs, competencies] = await Promise.all([lna.listLearningPrograms(db, ctx), listCompetencies(db, ctx)]);
  const { analysis, gaps, consolidated, causeSummary, trainingShare } = data;
  const tl = t.lna;
  const editable = analysis.status === "draft" || analysis.status === "in_review";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell title={analysis.title} subtitle={t.enums.lnaScope[analysis.scope]} breadcrumb={tl.title}>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Link href="/lna" className="text-[12px] text-fg-muted hover:text-fg">
          ← {tl.analyses}
        </Link>
        <StatusBadge status={analysis.status} label={t.enums.lnaStatus[analysis.status]} />
        <div className="ms-auto flex flex-wrap gap-2">
          {editable && <ApiButton path={`lna/${analysis.id}/generate`} label={tl.generate} variant="secondary" />}
          {analysis.status === "draft" && <ApiButton path={`lna/${analysis.id}/submit`} label={tl.submitForReview} />}
          {analysis.status === "in_review" && can(ctx, "lna.approve") && analysis.createdBy !== ctx.userId && (
            <ApiButton path={`lna/${analysis.id}/approve`} label={tl.approveAnalysis} />
          )}
        </div>
      </div>
      {analysis.strategicContext && (
        <p className="mb-6 max-w-3xl text-[13px] text-fg-muted leading-relaxed">
          <span className="font-medium text-fg">{tl.strategicContext}: </span>
          {analysis.strategicContext}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-fg">{tl.gaps}</h2>
            {editable && (
              <ApiFormDisclosure
                trigger={tl.addGap}
                path={`lna/${analysis.id}/gaps`}
                submitLabel={t.common.add}
                fields={[
                  {
                    name: "gapType",
                    label: t.common.gap,
                    type: "select",
                    required: true,
                    options: (["strategic_capability", "future_capability", "performance", "competency", "skill"] as const).map((g) => ({ value: g, label: t.enums.gapType[g] })),
                  },
                  { name: "source", label: t.common.evidence, type: "select", required: true, defaultValue: "strategic_plan", options: (["strategic_plan", "manager_input", "manual"] as const).map((g) => ({ value: g, label: t.enums.gapSource[g] })) },
                  { name: "description", label: t.common.description, type: "textarea", required: true },
                  { name: "competencyId", label: t.review.competencies, type: "select", options: competencies.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
                  { name: "affectedHeadcount", label: tl.headcount, type: "number", min: 1, defaultValue: 1 },
                  { name: "businessImpact", label: tl.impact, type: "number", required: true, min: 1, max: 5, step: 1 },
                  { name: "urgency", label: tl.urgency, type: "number", required: true, min: 1, max: 5, step: 1 },
                  { name: "evidenceNote", label: t.common.evidence, type: "textarea", required: true },
                ]}
              />
            )}
          </div>
          {editable && <p className="text-[11px] text-fg-subtle">{tl.generateHint}</p>}
          {gaps.length === 0 && <EmptyState>{tl.gapsEmpty}</EmptyState>}

          {gaps.map((g) => (
            <Card key={g.id} data-testid="lna-gap">
              <CardHeader className="items-start">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <StatusBadge status={g.band} label={`${tl.priority}: ${t.enums.priority[g.band]} (${formatNumber(locale, g.priorityScore)})`} />
                    <span className="text-[11px] text-fg-subtle">
                      {t.enums.gapType[g.gapType]} — {t.enums.gapSource[g.source]}
                    </span>
                  </div>
                  <CardTitle className="leading-snug">{g.competencyName ? loc(locale, g.competencyName, g.competencyNameAr) : t.enums.gapType[g.gapType]}</CardTitle>
                  <CardDescription dir="auto">{g.description}</CardDescription>
                  {g.employeeName && analysis.scope !== "individual" && <div className="text-[11px] text-fg-subtle mt-1">{loc(locale, g.employeeName, g.employeeNameAr)}</div>}
                </div>
                <div className="text-end text-[11px] text-fg-muted shrink-0">
                  <div>{tl.impact}: {formatNumber(locale, g.businessImpact)}</div>
                  <div>{tl.urgency}: {formatNumber(locale, g.urgency)}</div>
                  <div>{tl.headcount}: {formatNumber(locale, g.affectedHeadcount)}</div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {g.evidence.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-[11px] font-medium text-accent-fg">{tl.evidenceList} ({formatNumber(locale, g.evidence.length)})</summary>
                    <ul className="mt-1.5 space-y-1 border-s-2 border-bg-border ps-3">
                      {g.evidence.map((e, i) => (
                        <li key={i} className="text-[11px] text-fg-muted" dir="auto">
                          <span className="font-mono text-[10px] text-fg-subtle">{e.kind}</span> {e.note}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {editable && (
                  <ApiFormDisclosure
                    trigger={tl.rate}
                    variant="ghost"
                    method="PATCH"
                    path={`lna-gaps/${g.id}`}
                    submitLabel={t.common.save}
                    fields={[
                      { name: "businessImpact", label: tl.impact, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: g.businessImpact },
                      { name: "urgency", label: tl.urgency, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: g.urgency },
                      { name: "affectedHeadcount", label: tl.headcount, type: "number", min: 1, step: 1, defaultValue: g.affectedHeadcount },
                    ]}
                  />
                )}

                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-2">{tl.rootCauses}</div>
                  {g.causes.length === 0 ? (
                    <p className="text-[12px] text-warning-fg">{tl.noCauses}</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {g.causes.map((c) => (
                        <li key={c.id} className="text-[12px]">
                          <span className="font-medium text-fg">{t.enums.rootCause[c.category]}</span>{" "}
                          <span className="font-mono text-fg-subtle">{formatNumber(locale, Math.round(c.confidence * 100))}%</span>
                          <span className="text-fg-muted"> — {c.evidence}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {editable && (
                    <div className="mt-2">
                      <ApiFormDisclosure
                        trigger={tl.addCause}
                        variant="ghost"
                        path={`lna-gaps/${g.id}/causes`}
                        submitLabel={t.common.add}
                        fields={[
                          { name: "category", label: tl.rootCauses, type: "select", required: true, options: ROOT_CAUSES.map((c) => ({ value: c, label: t.enums.rootCause[c] })) },
                          { name: "confidence", label: tl.confidence, type: "number", required: true, min: 0, max: 1, step: 0.05 },
                          { name: "evidence", label: t.common.evidence, type: "textarea", required: true },
                        ]}
                      />
                    </div>
                  )}
                  {g.causes.length > 0 && (
                    <div className="mt-2 text-[11px] text-fg-muted">
                      {!g.suggestion.trainingAppropriate && <div>{tl.trainingNotIndicated}</div>}
                      {g.suggestion.dominantBarrier && <div>{fmt(tl.dominantBarrier, { cause: t.enums.rootCause[g.suggestion.dominantBarrier] })}</div>}
                      {g.suggestion.suggestions.length > 0 && (
                        <div>
                          {t.recs.suggested}: {g.suggestion.suggestions.map((s) => t.enums.intervention[s.type]).join(t.dir === "rtl" ? "، " : ", ")}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-2">{tl.interventions}</div>
                  <ul className="space-y-2">
                    {g.interventions.map((iv) => (
                      <li key={iv.id} className="rounded-lg border border-bg-border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-medium text-fg">{t.enums.intervention[iv.type]}</span>
                          <StatusBadge status={iv.status} label={t.enums.decision[iv.status]} />
                          {iv.programTitle && <span className="text-[11px] text-fg-subtle">{loc(locale, iv.programTitle, iv.programTitleAr)}</span>}
                          {iv.devActionId && <StatusBadge status="completed" label={tl.inIdp} />}
                        </div>
                        <p className="mt-1 text-[12px] text-fg-muted">{iv.rationale}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {iv.status === "proposed" && can(ctx, "lna.approve") && (
                            <>
                              <ApiButton path={`interventions/${iv.id}/decide`} body={{ decision: "approved" }} label={t.common.approve} variant="secondary" />
                              <ApiButton path={`interventions/${iv.id}/decide`} body={{ decision: "rejected" }} label={t.common.reject} variant="ghost" />
                            </>
                          )}
                          {iv.status === "approved" && !iv.devActionId && g.employeeId && ["formal_learning", "coaching", "mentoring", "job_rotation", "stretch_assignment"].includes(iv.type) && (
                            <ApiFormDisclosure
                              trigger={tl.toIdp}
                              path={`interventions/${iv.id}/to-idp`}
                              submitLabel={tl.toIdp}
                              fields={[
                                { name: "startDate", label: t.common.startDate, type: "date", required: true, defaultValue: today },
                                { name: "dueDate", label: t.common.dueDate, type: "date", required: true },
                                { name: "successCriteria", label: tl.successCriteria, type: "textarea", required: true },
                              ]}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {editable && g.causes.length > 0 && (
                    <div className="mt-2">
                      <ApiFormDisclosure
                        trigger={tl.propose}
                        variant="ghost"
                        path={`lna-gaps/${g.id}/interventions`}
                        submitLabel={t.common.add}
                        fields={[
                          { name: "type", label: tl.interventions, type: "select", required: true, options: INTERVENTIONS.map((i) => ({ value: i, label: t.enums.intervention[i] })) },
                          { name: "learningProgramId", label: tl.program, type: "select", options: programs.map((p) => ({ value: p.id, label: loc(locale, p.title, p.titleAr) })) },
                          { name: "rationale", label: tl.rationale, type: "textarea", required: true },
                        ]}
                      />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{tl.causeMix}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {Object.keys(causeSummary).length === 0 && <EmptyState>{t.common.none}</EmptyState>}
              {Object.entries(causeSummary).map(([k, n]) => (
                <div key={k} className="flex items-center justify-between text-[12px]">
                  <span className="text-fg">{t.enums.rootCause[k as keyof typeof t.enums.rootCause]}</span>
                  <span className="font-mono text-fg-muted">{formatNumber(locale, n)}</span>
                </div>
              ))}
              {trainingShare != null && <p className="pt-2 text-[11px] text-fg-subtle">{fmt(tl.trainingShare, { share: formatNumber(locale, trainingShare) })}</p>}
            </CardContent>
          </Card>
          {analysis.scope !== "individual" && (
            <Card>
              <CardHeader>
                <CardTitle>{tl.consolidated}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {consolidated.map((c) => (
                  <div key={c.competencyId ?? "none"} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-fg">{loc(locale, c.competencyName, c.competencyNameAr) || t.common.none}</span>
                    <span className="text-fg-muted">
                      {fmt(tl.affected, { count: formatNumber(locale, c.headcount) })} — {formatNumber(locale, c.maxPriority)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
