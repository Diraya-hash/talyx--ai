import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, LevelBar, StatusBadge } from "@/components/ui/status";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { RecommendationList } from "@/components/workflow/recommendations";
import { BOX_LABELS } from "@/domain/talent";
import { formatDate, formatNumber, loc } from "@/lib/i18n";
import { can, pageContext, tryRead } from "@/server/page";
import { isOrgWide } from "@/server/rbac";
import * as orgSvc from "@/server/services/org";
import * as perf from "@/server/services/performance";
import * as idpSvc from "@/server/services/idp";
import * as talent from "@/server/services/talent";
import * as succ from "@/server/services/succession";
import { employeeRecommendations } from "@/server/services/intelligence";
import { recommendLearning } from "@/server/services/learning";
import { careerOptions, listMoves } from "@/server/services/talent-intel";
import { ApiButton } from "@/components/workflow/api-button";
import { fmt } from "@/lib/i18n";

export default async function PersonPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { ctx, db, t, locale } = await pageContext();
  const emp = await tryRead(() => orgSvc.getEmployee(db, ctx, params.id));
  if (!emp) notFound();
  const isSelf = emp.id === ctx.employeeId;
  const sensitive = !isSelf && (isOrgWide(ctx) || ctx.role === "manager");

  const [review, feedback, history, idps, talentHist, nominations, intel, pips, competencies, learningRecs, options, moves] = await Promise.all([
    perf.latestFinalizedReview(db, ctx.orgId, emp.id),
    perf.listFeedback(db, ctx, emp.id),
    orgSvc.competencyHistory(db, ctx, emp.id),
    idpSvc.listIdps(db, ctx, emp.id),
    sensitive && can(ctx, "talent.view") ? talent.talentHistory(db, ctx, emp.id) : Promise.resolve(null),
    !isSelf && can(ctx, "succession.view") ? succ.nominationsForEmployee(db, ctx, emp.id) : Promise.resolve(null),
    employeeRecommendations(db, ctx, emp.id),
    perf.listImprovementPlans(db, ctx, emp.id),
    orgSvc.listCompetencies(db, ctx),
    recommendLearning(db, ctx, emp.id),
    careerOptions(db, ctx, emp.id),
    can(ctx, "talent.view") ? listMoves(db, ctx, emp.id) : Promise.resolve([]),
  ]);
  const tp = t.people;
  const openIdp = idps.find((i) => ["draft", "submitted", "active"].includes(i.status));
  const name = loc(locale, emp.fullName, emp.fullNameAr);

  return (
    <AppShell title={name} subtitle={loc(locale, emp.position?.title, emp.position?.titleAr)} breadcrumb={tp.profile}>
      <div className="mb-6 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-fg-muted">
        <span>{loc(locale, emp.department?.name, emp.department?.nameAr)}</span>
        {emp.manager && (
          <span>
            {t.common.manager}:{" "}
            <Link href={`/people/${emp.manager.id}`} className="text-fg hover:text-accent">
              {loc(locale, emp.manager.fullName, emp.manager.fullNameAr)}
            </Link>
          </span>
        )}
        <span>
          {tp.hireDate}: {formatDate(locale, emp.hireDate)}
        </span>
        <span className="font-mono">{emp.employeeNo}</span>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{tp.recommendations}</CardTitle>
                <CardDescription>{tp.recommendationsHint}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <RecommendationList items={intel.recommendations} t={t} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tp.competencyFit}</CardTitle>
              <div className="flex gap-2">
                {isSelf && (
                  <ApiFormDisclosure
                    trigger={tp.selfAssess}
                    path={`employees/${emp.id}/competencies`}
                    submitLabel={t.common.save}
                    extra={{ source: "self" }}
                    fields={competencyFields(t, locale, competencies)}
                  />
                )}
                {!isSelf && ctx.role !== "employee" && (
                  <ApiFormDisclosure
                    trigger={tp.assessCompetency}
                    path={`employees/${emp.id}/competencies`}
                    submitLabel={t.common.save}
                    fields={[
                      ...competencyFields(t, locale, competencies),
                      {
                        name: "source",
                        label: t.common.evidence,
                        type: "select",
                        required: true,
                        defaultValue: "manager",
                        options: [
                          { value: "manager", label: t.enums.source.manager },
                          { value: "assessment_centre", label: t.enums.source.assessment_centre },
                        ],
                      },
                    ]}
                  />
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {emp.competencyFit.length === 0 && <EmptyState>{tp.competencyFitEmpty}</EmptyState>}
              {emp.competencyFit.map((f) => (
                <div key={f.competencyId} className="grid grid-cols-[minmax(0,1fr)_120px_72px] items-center gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] text-fg truncate">{loc(locale, f.name, f.nameAr)}</div>
                    <div className="text-[10px] text-fg-subtle">{t.enums.category[f.category]}</div>
                  </div>
                  <LevelBar current={f.currentLevel} required={f.requiredLevel} />
                  <div className="text-end font-mono text-[11px] text-fg-muted">
                    {f.currentLevel != null ? formatNumber(locale, f.currentLevel) : "—"} / {formatNumber(locale, f.requiredLevel)}
                  </div>
                </div>
              ))}
              {history.length > 0 && (
                <details className="pt-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-accent-fg">{tp.competencyHistory}</summary>
                  <ul className="mt-2 space-y-1.5">
                    {history.slice(0, 25).map((h) => (
                      <li key={h.id} className="text-[11px] text-fg-muted">
                        <span className="text-fg">{loc(locale, h.competencyName, h.competencyNameAr)}</span>: {formatNumber(locale, h.level)} (
                        {(t.enums.source as Record<string, string>)[h.source] ?? h.source}, {formatDate(locale, h.assessedAt)}){h.evidence ? ` — ${h.evidence}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tp.feedback}</CardTitle>
              {!isSelf && (
                <ApiFormDisclosure
                  trigger={tp.giveFeedback}
                  path="feedback"
                  submitLabel={t.common.submit}
                  extra={{ toEmployeeId: emp.id }}
                  fields={[
                    { name: "type", label: t.common.status, type: "select", required: true, defaultValue: "recognition", options: (["recognition", "constructive", "request"] as const).map((v) => ({ value: v, label: t.enums.feedbackType[v] })) },
                    { name: "visibility", label: t.common.view, type: "select", required: true, defaultValue: "shared", options: (["shared", "manager_only"] as const).map((v) => ({ value: v, label: t.enums.visibility[v] })) },
                    { name: "competencyId", label: tp.linkedCompetency, type: "select", options: competencies.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
                    { name: "body", label: tp.feedbackBody, type: "textarea", required: true },
                  ]}
                />
              )}
            </CardHeader>
            <CardContent className="space-y-2">
              {feedback.length === 0 && <EmptyState>{tp.feedbackEmpty}</EmptyState>}
              {feedback.map((f) => (
                <div key={f.id} className="rounded-lg border border-bg-border p-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
                    <StatusBadge status={f.type === "recognition" ? "approved" : f.type === "constructive" ? "medium" : "submitted"} label={t.enums.feedbackType[f.type]} />
                    <span>{loc(locale, f.fromName, f.fromNameAr)}</span>
                    <span>{formatDate(locale, f.createdAt)}</span>
                    {f.visibility === "manager_only" && <span>({t.enums.visibility.manager_only})</span>}
                  </div>
                  <p className="mt-1.5 text-[13px] text-fg">{f.body}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{tp.latestReview}</CardTitle>
            </CardHeader>
            <CardContent>
              {review ? (
                <div>
                  <div className="text-3xl font-semibold font-mono text-fg">
                    {formatNumber(locale, review.finalRating!, 2)}
                    <span className="text-[13px] text-fg-subtle"> / {formatNumber(locale, review.scaleMax)}</span>
                  </div>
                  <Link href={`/performance/reviews/${review.id}`} className="text-[12px] text-accent-fg hover:text-accent">
                    {review.cycleName}
                  </Link>
                </div>
              ) : (
                <EmptyState>{tp.noReview}</EmptyState>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tp.development}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{tp.aspiration}</div>
                <p className="mt-1 text-[13px] text-fg">{emp.careerAspiration || tp.aspirationEmpty}</p>
                {isSelf && (
                  <div className="mt-2">
                    <ApiFormDisclosure
                      trigger={tp.editAspiration}
                      variant="ghost"
                      method="PATCH"
                      path={`employees/${emp.id}/aspiration`}
                      submitLabel={t.common.save}
                      columns={1}
                      fields={[{ name: "careerAspiration", label: tp.aspiration, type: "textarea", required: true, defaultValue: emp.careerAspiration ?? "" }]}
                    />
                  </div>
                )}
              </div>
              {openIdp ? (
                <Link href={`/development?employee=${emp.id}`} className="flex items-center justify-between rounded-lg border border-bg-border px-3 py-2 hover:bg-bg-elevated/40">
                  <span className="text-[13px] text-fg">{openIdp.title}</span>
                  <StatusBadge status={openIdp.status} label={t.enums.idpStatus[openIdp.status]} />
                </Link>
              ) : (
                <>
                  <EmptyState>{tp.developmentEmpty}</EmptyState>
                  <ApiFormDisclosure
                    trigger={tp.createPlan}
                    path="idps"
                    submitLabel={t.common.create}
                    columns={1}
                    extra={{ employeeId: emp.id, careerAspiration: emp.careerAspiration }}
                    fields={[{ name: "title", label: t.development.planTitle, required: true, defaultValue: `${t.development.plan} ${new Date().getFullYear()}` }]}
                  />
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t.learning.recommendations}</CardTitle>
                <CardDescription>{t.learning.recommendationsHint}</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2" data-testid="learning-recommendations">
              {learningRecs.length === 0 && <EmptyState>{t.learning.recommendationsEmpty}</EmptyState>}
              {learningRecs.map((r) => (
                <div key={`${r.program.id}-${r.gap.competencyId}`} className="rounded-lg border border-bg-border p-3 text-[12px]">
                  <div className="font-medium text-fg">{loc(locale, r.program.title, r.program.titleAr)}</div>
                  <div className="mt-0.5 text-fg-muted">
                    {fmt(t.learning.forGap, { competency: loc(locale, r.gap.name, r.gap.nameAr), current: r.gap.current ?? "—", required: r.gap.required })}
                    {r.gap.origin === "succession" && ` ${fmt(t.learning.forSuccession, { position: r.gap.position ?? "" })}`}
                  </div>
                  {r.suitability === "not_indicated" && <div className="mt-1 text-warning-fg">{t.learning.notIndicated}</div>}
                  {r.suitability === "unknown" && <div className="mt-1 text-fg-subtle">{t.learning.causeUnknown}</div>}
                  {r.suitability !== "not_indicated" && (
                    <div className="mt-2">
                      <ApiButton
                        path="learning/enrollments"
                        body={{
                          employeeId: emp.id,
                          programId: r.program.id,
                          source: isSelf ? "self" : r.gap.origin === "succession" ? "succession" : r.lnaGapId ? "lna" : "manager",
                          sourceRef: r.gap.origin === "succession" ? r.gap.ref : (r.lnaGapId ?? null),
                        }}
                        label={t.learning.enroll}
                        variant="secondary"
                      />
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          {options.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t.talentIntel.careerOptions}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2" data-testid="career-options">
                {options.map((o) => (
                  <div key={o.path.id} className="rounded-lg border border-bg-border p-3 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-fg">{loc(locale, o.position.title, o.position.titleAr)}</span>
                      {o.fit != null && <span className="font-mono text-fg-muted">{fmt(t.talentIntel.fit, { pct: formatNumber(locale, o.fit) })}</span>}
                    </div>
                    {o.gaps.length > 0 && (
                      <div className="mt-1 text-fg-muted">
                        {o.gaps.map((g) => `${loc(locale, g.name, g.nameAr)} ${g.current ?? "—"}/${g.required}`).join(t.dir === "rtl" ? "، " : ", ")}
                      </div>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {moves.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t.talentIntel.moves}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {moves.map((m) => (
                  <div key={m.id} className="text-[12px] text-fg-muted">
                    <span className="text-fg">{t.talentIntel.moveType[m.moveType]}</span> — {formatDate(locale, m.effectiveDate)}
                    {m.nominationId && ` — ${t.talentIntel.successionHit}`}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {talentHist && (
            <Card>
              <CardHeader>
                <CardTitle>{tp.talent}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {talentHist.length === 0 && <EmptyState>{tp.talentEmpty}</EmptyState>}
                {talentHist.map((a) => (
                  <div key={a.id} className="rounded-lg border border-bg-border p-3 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-fg">
                        {t.talent.box} {formatNumber(locale, a.box)}: {BOX_LABELS[a.box][locale]}
                      </span>
                      <StatusBadge status={a.status} label={t.enums.assessmentStatus[a.status]} />
                    </div>
                    <div className="mt-1 text-fg-muted">
                      {t.talent.performance} {formatNumber(locale, a.performanceRating, 2)}, {t.talent.potential} {formatNumber(locale, a.potentialScore, 2)}, {t.talent.flightRisk}: {t.enums.risk[a.flightRisk]}
                    </div>
                    <div className="mt-1 text-[11px] text-fg-subtle">
                      {formatDate(locale, a.createdAt)}
                      {a.movement && ` — ${t.talentIntel.movement[a.movement]}`}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {nominations && (
            <Card>
              <CardHeader>
                <CardTitle>{tp.succession}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {nominations.length === 0 && <EmptyState>{tp.successionEmpty}</EmptyState>}
                {nominations.map((n) => (
                  <div key={n.id} className="rounded-lg border border-bg-border p-3 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-fg">{loc(locale, n.positionTitle, n.positionTitleAr)}</span>
                      <StatusBadge status={n.status} label={t.enums.nominationStatus[n.status]} />
                    </div>
                    <div className="mt-1 text-fg-muted">{loc(locale, n.readinessLabel, n.readinessLabelAr)}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {pips.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{tp.improvementPlans}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {pips.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border border-bg-border px-3 py-2 text-[12px]">
                    <span className="text-fg">
                      {formatDate(locale, p.startDate)} – {formatDate(locale, p.endDate)}
                    </span>
                    <StatusBadge status={p.status} label={t.enums.pipStatus[p.status]} />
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

function competencyFields(t: import("@/lib/i18n").Dictionary, locale: "en" | "ar", competencies: { id: string; name: string; nameAr: string | null }[]) {
  return [
    { name: "competencyId", label: t.review.competencies, type: "select" as const, required: true, options: competencies.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
    { name: "level", label: t.common.level, type: "number" as const, required: true, min: 1, max: 5, step: 1 },
    { name: "evidence", label: t.common.evidence, type: "textarea" as const, required: true },
  ];
}
