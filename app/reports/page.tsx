import Link from "next/link";
import { Download } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/status";
import { ReportBanner, ReportTable } from "@/components/workflow/report-table";
import { pageContext } from "@/server/page";
import { reportCatalog, runReport, type Domain } from "@/server/services/reports";
import { cn } from "@/lib/utils";

const DOMAINS: Domain[] = ["performance", "lna", "talent", "succession", "development"];

export default async function ReportsPage(props: { searchParams: Promise<{ r?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const tr = t.reportsLive;
  const catalog = reportCatalog(ctx);
  const selected = catalog.find((c) => c.key === searchParams.r) ?? catalog[0];
  const report = selected ? await runReport(db, ctx, selected.key) : null;
  const title = (k: string) => (tr.titles as Record<string, string>)[k] ?? k;
  const desc = (k: string) => (tr.descriptions as Record<string, string>)[k] ?? "";

  return (
    <AppShell title={t.nav.reports} subtitle={selected ? title(selected.key) : tr.choose}>
      {catalog.length === 0 ? (
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <nav className="space-y-4" aria-label={tr.choose}>
            {DOMAINS.filter((d) => catalog.some((c) => c.domain === d)).map((d) => (
              <div key={d}>
                <div className="px-2 mb-1.5 text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">{tr.domains[d]}</div>
                <ul className="space-y-0.5">
                  {catalog
                    .filter((c) => c.domain === d)
                    .map((c) => (
                      <li key={c.key}>
                        <Link
                          href={`/reports?r=${c.key}`}
                          className={cn("block rounded-md px-2.5 py-1.5 text-[13px] transition-colors", c.key === selected?.key ? "bg-bg-elevated text-fg font-medium" : "text-fg-muted hover:bg-bg-elevated/60 hover:text-fg")}
                        >
                          {title(c.key)}
                        </Link>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </nav>
          {report && (
            <Card>
              <CardHeader className="items-start">
                <div>
                  <CardTitle>{title(report.key)}</CardTitle>
                  <CardDescription>{desc(report.key)}</CardDescription>
                </div>
                <a href={`/api/reports/${report.key}`} className="inline-flex items-center gap-1.5 rounded-lg border border-bg-border px-3 py-1.5 text-[12px] text-fg-muted hover:bg-bg-elevated hover:text-fg" data-testid="csv-link">
                  <Download className="h-3.5 w-3.5" strokeWidth={2} />
                  {tr.csv}
                </a>
              </CardHeader>
              <CardContent className="space-y-4">
                <ReportBanner report={report} t={t} locale={locale} />
                <ReportTable report={report} t={t} locale={locale} />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </AppShell>
  );
}
