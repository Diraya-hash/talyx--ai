import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/status";
import { formatDate } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import { listAudit } from "@/server/services/org";

export default async function AuditPage(props: { searchParams: Promise<{ entityType?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const ta = t.audit;
  if (!can(ctx, "audit.view")) {
    return (
      <AppShell title={ta.title} subtitle={ta.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const entries = await listAudit(db, ctx, { entityType: searchParams.entityType, limit: 300 });
  return (
    <AppShell title={ta.title} subtitle={ta.subtitle}>
      <Card>
        <CardContent className="p-0">
          {entries.length === 0 ? (
            <div className="p-5"><EmptyState>{ta.empty}</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-bg-border text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                    <th className="px-5 py-3 text-start font-semibold">{ta.when}</th>
                    <th className="px-3 py-3 text-start font-semibold">{ta.action}</th>
                    <th className="px-3 py-3 text-start font-semibold">{ta.entity}</th>
                    <th className="px-3 py-3 text-start font-semibold">{ta.actor}</th>
                    <th className="px-5 py-3 text-start font-semibold">{t.common.reason}</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} className="border-b border-bg-border last:border-0 align-top">
                      <td className="px-5 py-2 whitespace-nowrap text-fg-muted">
                        {formatDate(locale, e.createdAt)} <span className="font-mono text-[10px]">{new Date(e.createdAt).toISOString().slice(11, 19)}</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-fg" dir="ltr">{e.action}</td>
                      <td className="px-3 py-2 text-fg-muted">
                        <a href={`/audit?entityType=${e.entityType}`} className="hover:text-fg font-mono text-[11px]" dir="ltr">
                          {e.entityType}
                        </a>
                      </td>
                      <td className="px-3 py-2 text-fg-muted">{e.actor ?? "—"}</td>
                      <td className="px-5 py-2 text-fg-muted max-w-md">{e.reason ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </AppShell>
  );
}
