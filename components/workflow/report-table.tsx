// Renders a ReportResult in either language (server-safe).

import { Database, FlaskConical } from "lucide-react";
import type { Cell, Column, ReportResult } from "@/server/services/reports";
import { fmt, formatDate, formatNumber, loc, type Dictionary, type Locale } from "@/lib/i18n";
import { EmptyState, Stat } from "@/components/ui/status";
import { cn } from "@/lib/utils";

/** Dictionary lookup for an enum value used in a report column. */
function enumLabel(t: Dictionary, name: string | undefined, value: string): string {
  const special: Record<string, Record<string, string>> = {
    segments: t.talentIntel.segments,
    moveType: t.talentIntel.moveType,
    riskReasons: t.succession.reasons,
  };
  const table = (name && (special[name] ?? (t.enums as Record<string, Record<string, string>>)[name])) || {};
  return table[value] ?? value;
}

export function columnLabel(t: Dictionary, locale: Locale, c: { key: string; label?: { en: string; ar: string | null } }) {
  if (c.label) return loc(locale, c.label.en, c.label.ar);
  return (t.reportsLive.labels as Record<string, string>)[c.key] ?? c.key;
}

function renderCell(t: Dictionary, locale: Locale, c: Column, v: Cell) {
  if (v == null || v === "") return <span className="text-fg-dim">—</span>;
  if (typeof v === "object") return loc(locale, v.en, v.ar);
  switch (c.type) {
    case "number":
      return <span className="font-mono">{formatNumber(locale, Number(v), 2)}</span>;
    case "percent":
      return <span className="font-mono">{formatNumber(locale, Number(v))}%</span>;
    case "date":
      return formatDate(locale, String(v));
    case "enum":
      return String(v)
        .split(",")
        .filter(Boolean)
        .map((x) => enumLabel(t, c.enum, x))
        .join(c.enum === "riskReasons" ? " " : ", ");
    default:
      return String(v);
  }
}

export function ReportBanner({ report, t, locale }: { report: Pick<ReportResult, "demo" | "generatedAt" | "scope">; t: Dictionary; locale: Locale }) {
  const tr = t.reportsLive;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[12px]", report.demo ? "border-warning/30 bg-warning-subtle text-warning-fg" : "border-success/30 bg-success-subtle text-success-fg")}
      data-testid={report.demo ? "demo-data" : "live-data"}
    >
      {report.demo ? <FlaskConical className="h-3.5 w-3.5" strokeWidth={2} /> : <Database className="h-3.5 w-3.5" strokeWidth={2} />}
      <span className="font-medium">{report.demo ? tr.demo : tr.live}</span>
      <span className="opacity-80">
        {fmt(tr.generated, { date: formatDate(locale, report.generatedAt) })} — {report.scope === "organization" ? tr.scopeOrg : tr.scopeTeam}
      </span>
    </div>
  );
}

export function ReportTable({ report, t, locale }: { report: ReportResult; t: Dictionary; locale: Locale }) {
  return (
    <div className="space-y-4">
      {report.summary.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {report.summary.map((s) => (
            <Stat
              key={s.key}
              label={columnLabel(t, locale, s)}
              value={s.value == null ? "—" : s.type === "percent" ? `${formatNumber(locale, s.value)}%` : formatNumber(locale, s.value, 2)}
            />
          ))}
        </div>
      )}
      {report.rows.length === 0 ? (
        <EmptyState>{t.reportsLive.empty}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-bg-border bg-bg-surface">
          <table className="w-full text-[12px]" data-testid="report-table">
            <thead>
              <tr className="border-b border-bg-border text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                {report.columns.map((c) => (
                  <th key={c.key} className={cn("px-3 py-2 font-semibold", ["number", "percent"].includes(c.type) ? "text-end" : "text-start")}>
                    {columnLabel(t, locale, c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, i) => (
                <tr key={i} className="border-b border-bg-border last:border-0 align-top">
                  {report.columns.map((c) => (
                    <td key={c.key} className={cn("px-3 py-2 text-fg", ["number", "percent"].includes(c.type) && "text-end")}>
                      {renderCell(t, locale, c, row[c.key] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
