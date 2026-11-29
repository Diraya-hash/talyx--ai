import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/status";
import { formatDate, loc } from "@/lib/i18n";
import { pageContext } from "@/server/page";
import { listEmployees } from "@/server/services/org";

export default async function PeoplePage() {
  const { ctx, db, t, locale } = await pageContext();
  const people = await listEmployees(db, ctx);
  return (
    <AppShell title={t.people.title} subtitle={t.people.subtitle}>
      <Card>
        <CardContent className="p-0">
          {people.length === 0 ? (
            <div className="p-5"><EmptyState>{t.people.empty}</EmptyState></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-bg-border text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                    <th className="px-5 py-3 text-start font-semibold">{t.common.employee}</th>
                    <th className="px-3 py-3 text-start font-semibold">{t.common.position}</th>
                    <th className="px-3 py-3 text-start font-semibold hidden md:table-cell">{t.common.department}</th>
                    <th className="px-5 py-3 text-start font-semibold hidden md:table-cell">{t.people.hireDate}</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.id} className="border-b border-bg-border last:border-0 hover:bg-bg-elevated/40">
                      <td className="px-5 py-3">
                        <Link href={`/people/${p.id}`} className="font-medium text-fg hover:text-accent">
                          {loc(locale, p.fullName, p.fullNameAr)}
                        </Link>
                        <div className="text-[11px] text-fg-subtle font-mono">{p.employeeNo}</div>
                      </td>
                      <td className="px-3 py-3 text-fg-muted">{loc(locale, p.positionTitle, p.positionTitleAr)}</td>
                      <td className="px-3 py-3 text-fg-muted hidden md:table-cell">{loc(locale, p.departmentName, p.departmentNameAr)}</td>
                      <td className="px-5 py-3 text-fg-muted hidden md:table-cell">{formatDate(locale, p.hireDate)}</td>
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
