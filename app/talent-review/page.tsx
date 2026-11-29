import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { NineBoxGrid } from "@/components/succession/nine-box-grid";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { BOX_LABELS } from "@/domain/talent";
import { fmt, formatDate, formatNumber, loc } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import * as talent from "@/server/services/talent";
import { calibrationLog } from "@/server/services/performance";

export default async function TalentReviewPage() {
  const { ctx, db, t, locale } = await pageContext();
  const tr = t.talentReview;
  if (!can(ctx, "talent.view")) {
    return (
      <AppShell title={tr.title} subtitle={tr.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const [grid, calibrations] = await Promise.all([talent.talentGrid(db, ctx), calibrationLog(db, ctx)]);
  const boxLabels = Object.fromEntries(Object.entries(BOX_LABELS).map(([k, v]) => [Number(k), v[locale]]));

  return (
    <AppShell title={tr.title} subtitle={tr.subtitle}>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>{tr.grid}</CardTitle>
              {grid.framework && (
                <CardDescription>
                  {grid.framework.name} —{" "}
                  {fmt(t.talent.thresholds, {
                    pm: grid.framework.performanceMediumMin,
                    ph: grid.framework.performanceHighMin,
                    qm: grid.framework.potentialMediumMin,
                    qh: grid.framework.potentialHighMin,
                  })}
                </CardDescription>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {grid.placements.length === 0 ? (
              <EmptyState>{tr.gridEmpty}</EmptyState>
            ) : (
              <NineBoxGrid
                boxLabels={boxLabels}
                axis={{ performance: tr.performanceAxis, potential: tr.potentialAxis, low: t.enums.priority.low, medium: t.enums.priority.medium, high: t.enums.priority.high }}
                people={grid.placements.map((p) => ({
                  id: p.id,
                  employeeId: p.employeeId,
                  name: loc(locale, p.fullName, p.fullNameAr),
                  subtitle: loc(locale, p.positionTitle, p.positionTitleAr),
                  performanceBand: p.performanceBand,
                  potentialBand: p.potentialBand,
                  detail: `${t.talent.performance} ${formatNumber(locale, p.performanceRating, 2)}, ${t.talent.potential} ${formatNumber(locale, p.potentialScore, 2)} (${p.cycleName ?? ""})`,
                }))}
              />
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t.talent.pending}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {grid.pending.length === 0 && <EmptyState>{t.talent.pendingEmpty}</EmptyState>}
              {grid.pending.map((a) => (
                <div key={a.id} className="rounded-lg border border-bg-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/people/${a.employeeId}`} className="text-[13px] font-medium text-fg hover:text-accent">
                      {loc(locale, a.fullName, a.fullNameAr)}
                    </Link>
                    <StatusBadge status={a.status} label={`${t.talent.box} ${formatNumber(locale, a.box)}`} />
                  </div>
                  <p className="mt-1 text-[12px] text-fg-muted">{a.rationale}</p>
                  <div className="mt-1 text-[11px] text-fg-subtle">
                    {t.talent.performance} {formatNumber(locale, a.performanceRating, 2)}, {t.talent.potential} {formatNumber(locale, a.potentialScore, 2)}
                  </div>
                  {can(ctx, "talent.decide") && a.assessedBy !== ctx.userId && (
                    <div className="mt-2">
                      <ApiFormDisclosure
                        trigger={t.common.actions}
                        path={`talent/assessments/${a.id}/decide`}
                        submitLabel={t.common.save}
                        columns={1}
                        fields={[
                          { name: "decision", label: t.common.status, type: "select", required: true, options: [{ value: "approved", label: t.common.approve }, { value: "rejected", label: t.common.reject }] },
                          { name: "note", label: t.talent.decisionNote, type: "textarea", required: true },
                        ]}
                      />
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr.calibrationLog}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {calibrations.length === 0 && <EmptyState>{tr.calibrationEmpty}</EmptyState>}
              {calibrations.map((c) => (
                <div key={c.id} className="rounded-lg border border-bg-border p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-fg">{loc(locale, c.fullName, c.fullNameAr)}</span>
                    <span className="font-mono text-fg-muted">
                      {c.fromRating != null ? formatNumber(locale, c.fromRating, 2) : "—"} → {formatNumber(locale, c.toRating, 2)}
                    </span>
                  </div>
                  <p className="mt-1 text-fg-muted">{c.reason}</p>
                  <div className="mt-1 text-[11px] text-fg-subtle">
                    {c.cycleName}, {c.sessionName}, {formatDate(locale, c.createdAt)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
