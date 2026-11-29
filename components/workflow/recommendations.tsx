// Renders intelligence recommendations with their evidence trail (server-safe).

import { ShieldAlert, Sparkles } from "lucide-react";
import type { Recommendation } from "@/domain/intelligence";
import { fmt, type Dictionary } from "@/lib/i18n";
import { EmptyState, StatusBadge } from "@/components/ui/status";

export function recommendationText(t: Dictionary, r: Recommendation): string {
  const params = { ...r.params } as Record<string, string | number>;
  if (r.type === "escalate_barrier") params.cause = t.enums.rootCause[params.cause as keyof Dictionary["enums"]["rootCause"]] ?? params.cause;
  const template = r.type === "add_idp_objective" && r.params.profile === "high_performer" ? t.recs.add_idp_objective_high : t.recs[r.type];
  return fmt(template, params);
}

const methodLabel = (t: Dictionary, m: string) =>
  (t.enums.method as Record<string, string>)[m] ?? (t.enums.intervention as Record<string, string>)[m] ?? m;

export function RecommendationList({ items, t }: { items: Recommendation[]; t: Dictionary }) {
  if (items.length === 0) return <EmptyState>{t.people.recommendationsEmpty}</EmptyState>;
  return (
    <ul className="space-y-3" data-testid="recommendations">
      {items.map((r) => (
        <li key={r.key} className="rounded-lg border border-bg-border p-3">
          <div className="flex items-start gap-2">
            <Sparkles className="h-3.5 w-3.5 mt-0.5 text-accent shrink-0" strokeWidth={2} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={r.severity} label={t.enums.priority[r.severity]} />
                {r.requiresApproval && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-warning-fg">
                    <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                    {t.common.requiresApproval}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[13px] text-fg leading-snug">{recommendationText(t, r)}</p>
              {r.suggestedMethods && r.suggestedMethods.length > 0 && (
                <p className="mt-1 text-[11px] text-fg-muted">
                  {t.recs.suggested}: {r.suggestedMethods.map((m) => methodLabel(t, m)).join(t.dir === "rtl" ? "، " : ", ")}
                  {r.params.causeAnalysis === "pending" && <span className="block text-fg-subtle">{t.recs.causePending}</span>}
                </p>
              )}
              {r.evidence.length > 0 && (
                <details className="mt-2 group">
                  <summary className="cursor-pointer text-[11px] font-medium text-accent-fg">{t.common.traceable}</summary>
                  <ul className="mt-1.5 space-y-1 border-s-2 border-bg-border ps-3">
                    {r.evidence.map((e, i) => (
                      <li key={`${e.id}-${i}`} className="text-[11px] text-fg-muted" dir="auto">
                        <span className="font-mono text-[10px] text-fg-subtle">{e.kind}</span> {e.note}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
