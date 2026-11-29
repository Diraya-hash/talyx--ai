import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Stat, StatusBadge } from "@/components/ui/status";
import { ReportBanner, ReportTable } from "@/components/workflow/report-table";
import { reportCatalog, runReport } from "@/server/services/reports";
import { getOrganization } from "@/server/services/users";
import { fmt, formatNumber, loc } from "@/lib/i18n";
import { pageContext } from "@/server/page";
import { orgOverview } from "@/server/services/insights";

export default async function DashboardPage() {
  const { ctx, db, t, locale } = await pageContext();
  const o = await orgOverview(db, ctx);
  const td = t.dashboard;
  const completion = o.reviews.total ? Math.round((o.reviews.finalized / o.reviews.total) * 100) : null;
  // Real report snapshots the viewer is allowed to see.
  const allowed = new Set(reportCatalog(ctx).map((c) => c.key));
  const snapshots = await Promise.all(
    ["performance_distribution", "talent_distribution", "learning_participation", "positions_without_successors"].filter((k) => allowed.has(k)).map((k) => runReport(db, ctx, k))
  );
  const org = await getOrganization(db, ctx);

  return (
    <AppShell title={td.title} subtitle={td.subtitle}>
      <section className="mb-8" data-testid="live-overview">
        <div className="mb-4">
          <h2 className="text-2xl font-semibold tracking-tight text-fg">{td.liveTitle}</h2>
          <p className="mt-1 text-[13px] text-fg-muted">{td.liveSubtitle}</p>
        </div>
        <div className="mb-4">
          <ReportBanner report={{ demo: org.isDemo, generatedAt: new Date().toISOString(), scope: ctx.role === "admin" || ctx.role === "hrbp" ? "organization" : "team" }} t={t} locale={locale} />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Stat label={td.headcount} value={formatNumber(locale, o.headcount)} />
          <Stat
            label={td.reviewCompletion}
            value={completion != null ? `${formatNumber(locale, completion)}%` : "—"}
            hint={o.cycle ? fmt(td.reviewCompletionHint, { cycle: o.cycle.name, done: formatNumber(locale, o.reviews.finalized), total: formatNumber(locale, o.reviews.total) }) : undefined}
          />
          {o.succession && (
            <Stat
              label={td.coverage}
              value={o.succession.coverageRate != null ? `${formatNumber(locale, o.succession.coverageRate)}%` : "—"}
              hint={fmt(td.coverageHint, { covered: formatNumber(locale, o.succession.criticalWithReadyNow), total: formatNumber(locale, o.succession.criticalPositions) })}
              tone={o.succession.coverageRate != null && o.succession.coverageRate < 50 ? "warning" : undefined}
            />
          )}
          <Stat label={td.activeIdps} value={formatNumber(locale, o.plans.active)} hint={fmt(td.activeIdpsHint, { overdue: formatNumber(locale, o.plans.overdue) })} tone={o.plans.overdue > 0 ? "warning" : undefined} />
          <Stat label={td.pending} value={formatNumber(locale, o.pending)} hint={td.pendingHint} />
        </div>

        {(o.succession || o.priorities) && (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {o.succession && (
              <Card>
                <CardHeader>
                  <CardTitle>{td.atRiskRoles}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {o.succession.atRiskRoles.length === 0 && <EmptyState>{td.atRiskEmpty}</EmptyState>}
                  {o.succession.atRiskRoles.map((r) => (
                    <Link key={r.id} href="/succession" className="block rounded-lg border border-bg-border px-3 py-2 hover:bg-bg-elevated/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-fg">{loc(locale, r.title, r.titleAr)}</span>
                        <StatusBadge status={r.level} label={t.enums.risk[r.level]} />
                      </div>
                      <div className="mt-0.5 text-[11px] text-fg-muted">{r.reasons.map((x) => t.succession.reasons[x]).join(" ")}</div>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            )}
            {o.priorities && (
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>{td.topPriorities}</CardTitle>
                    <CardDescription>{t.lna.prioritiesHint}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {o.priorities.length === 0 && <EmptyState>{td.topPrioritiesEmpty}</EmptyState>}
                  {o.priorities.map((p) => (
                    <div key={p.competencyId ?? "none"} className="flex items-center justify-between gap-2 rounded-lg border border-bg-border px-3 py-2">
                      <span className="text-[13px] text-fg">{loc(locale, p.competencyName, p.competencyNameAr) || t.common.none}</span>
                      <StatusBadge status={p.band} label={`${t.enums.priority[p.band]} ${formatNumber(locale, p.maxPriority)}`} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </section>

      {snapshots.length > 0 && (
        <section className="grid gap-6 lg:grid-cols-2" data-testid="report-snapshots">
          {snapshots.map((r) => (
            <Card key={r.key} className="min-w-0">
              <CardHeader>
                <div>
                  <CardTitle>{(t.reportsLive.titles as Record<string, string>)[r.key]}</CardTitle>
                  <CardDescription>{(t.reportsLive.descriptions as Record<string, string>)[r.key]}</CardDescription>
                </div>
                <Link href={`/reports?r=${r.key}`} className="shrink-0 text-[12px] text-accent-fg hover:text-accent">
                  {t.reportsLive.open}
                </Link>
              </CardHeader>
              <CardContent>
                <ReportTable report={{ ...r, rows: r.rows.slice(0, 6) }} t={t} locale={locale} />
              </CardContent>
            </Card>
          ))}
        </section>
      )}
    </AppShell>
  );
}
