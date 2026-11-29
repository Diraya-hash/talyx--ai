import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { fmt, formatDate, formatNumber, loc } from "@/lib/i18n";
import { pageContext, tryRead } from "@/server/page";
import * as perf from "@/server/services/performance";
import { RatingForm } from "./rating-form";

export default async function ReviewPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { ctx, db, t, locale } = await pageContext();
  const data = await tryRead(() => perf.getReview(db, ctx, params.id));
  if (!data) notFound();
  const { review, cycle, scale, employee, goals, competencies, ratings, calibrations, weightCheck, permissions } = data;
  const tr = t.review;
  const name = loc(locale, employee.fullName, employee.fullNameAr);
  const rated = (rater: "self" | "manager", kind: "goal" | "competency", id: string) =>
    ratings.find((r) => r.rater === rater && r.subject === kind && (kind === "goal" ? r.goalId === id : r.competencyId === id));

  const subjects = [
    ...goals.map((g) => ({ kind: "goal" as const, id: g.id, label: g.title, meta: `${formatNumber(locale, g.weight)}%` })),
    ...competencies.map((c) => ({ kind: "competency" as const, id: c.id, label: loc(locale, c.name, c.nameAr), meta: `${t.common.required} ${formatNumber(locale, c.requiredLevel)}` })),
  ];
  const canWrite = permissions.canSelfAssess || permissions.canManagerAssess;

  return (
    <AppShell title={tr.title} subtitle={name} breadcrumb={cycle.name}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`/performance?cycle=${cycle.id}`} className="text-[12px] text-fg-muted hover:text-fg">
          ← {t.performance.title}
        </Link>
        <StatusBadge status={review.status} label={t.enums.reviewStatus[review.status]} />
        <StatusBadge status={cycle.status} label={t.enums.cycleStatus[cycle.status]} />
        {review.calculatedRating != null && (
          <span className="text-[12px] text-fg-muted">
            {tr.calculatedRating}: <span className="font-mono text-fg">{formatNumber(locale, review.calculatedRating, 2)}</span>
          </span>
        )}
        {review.finalRating != null && (
          <span className="text-[12px] text-fg-muted">
            {tr.finalRating}: <span className="font-mono text-fg font-semibold">{formatNumber(locale, review.finalRating, 2)}</span>
          </span>
        )}
      </div>

      {!weightCheck.valid && goals.length > 0 && (
        <div className="mb-4 rounded-lg border border-warning/30 bg-warning-subtle px-3 py-2 text-[12px] text-warning-fg">
          {fmt(tr.weightWarning, { total: weightCheck.total })}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>{permissions.canManagerAssess ? tr.managerAssessment : permissions.canSelfAssess ? tr.selfAssessment : tr.title}</CardTitle>
              <CardDescription>
                <span data-testid="rating-scale">{scale.map((p) => `${formatNumber(locale, p.value)} ${loc(locale, p.label, (p as { labelAr?: string }).labelAr)}`).join(t.dir === "rtl" ? "، " : ", ")}</span>
                {!canWrite && ` — ${tr.readOnly}`}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {canWrite ? (
              <RatingForm
                reviewId={review.id}
                mode={permissions.canManagerAssess ? "manager" : "self"}
                scaleMax={cycle.ratingScaleMax}
                subjects={subjects}
                selfRatings={Object.fromEntries(ratings.filter((r) => r.rater === "self").map((r) => [r.goalId ?? r.competencyId!, r.rating]))}
              />
            ) : (
              <div className="space-y-2">
                {subjects.length === 0 && <EmptyState>{t.common.emptyTitle}</EmptyState>}
                {subjects.map((s) => {
                  const self = rated("self", s.kind, s.id);
                  const mgr = rated("manager", s.kind, s.id);
                  return (
                    <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-bg-border px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] text-fg">{s.label}</div>
                        <div className="text-[11px] text-fg-subtle">{s.kind === "goal" ? tr.goals : tr.competencies} — {s.meta}</div>
                        {mgr?.comment && <div className="mt-1 text-[11px] text-fg-muted">{mgr.comment}</div>}
                      </div>
                      <div className="text-[11px] text-fg-muted">
                        {tr.self}: <span className="font-mono text-fg">{self ? formatNumber(locale, self.rating) : "—"}</span>
                      </div>
                      <div className="text-[11px] text-fg-muted">
                        {tr.manager}: <span className="font-mono text-fg">{mgr ? formatNumber(locale, mgr.rating) : "—"}</span>
                      </div>
                    </div>
                  );
                })}
                {review.employeeId === ctx.employeeId && review.status !== "finalized" && (
                  <p className="text-[11px] text-fg-subtle">{tr.hiddenUntilFinal}</p>
                )}
              </div>
            )}
            {(review.selfComment || review.managerComment) && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 text-[12px]">
                {review.selfComment && (
                  <div className="rounded-lg bg-bg-elevated/50 p-3">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-1">{tr.selfAssessment}</div>
                    {review.selfComment}
                  </div>
                )}
                {review.managerComment && (
                  <div className="rounded-lg bg-bg-elevated/50 p-3">
                    <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-1">{tr.managerAssessment}</div>
                    {review.managerComment}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{tr.calibration}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {permissions.canCalibrate && (
              <ApiFormDisclosure
                trigger={tr.calibrate}
                path={`reviews/${review.id}/calibrate`}
                submitLabel={t.common.save}
                columns={1}
                fields={[
                  { name: "sessionName", label: tr.session, required: true },
                  { name: "toRating", label: tr.newRating, type: "number", required: true, min: 1, max: cycle.ratingScaleMax, step: 0.1 },
                  { name: "reason", label: t.common.reason, type: "textarea", required: true },
                ]}
              />
            )}
            {permissions.canFinalize && <ApiButton path={`reviews/${review.id}/finalize`} label={tr.finalize} variant="secondary" />}
            <div>
              <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-2">{tr.calibrationHistory}</div>
              {calibrations.length === 0 ? (
                <EmptyState>{tr.noCalibration}</EmptyState>
              ) : (
                <ul className="space-y-2">
                  {calibrations.map((c) => (
                    <li key={c.id} className="rounded-lg border border-bg-border p-3 text-[12px]">
                      <div className="font-mono text-fg">
                        {c.fromRating != null ? formatNumber(locale, c.fromRating, 2) : "—"} → {formatNumber(locale, c.toRating, 2)}
                      </div>
                      <div className="text-fg-muted mt-1">{c.reason}</div>
                      <div className="text-[11px] text-fg-subtle mt-1">
                        {c.sessionName}, {formatDate(locale, c.createdAt)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
