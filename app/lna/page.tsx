import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { fmt, formatDate, formatNumber, loc } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import * as lna from "@/server/services/lna";
import { listDepartments, listEmployees } from "@/server/services/org";

export default async function LnaPage() {
  const { ctx, db, t, locale } = await pageContext();
  const tl = t.lna;
  if (!can(ctx, "lna.manage")) {
    return (
      <AppShell title={tl.title} subtitle={tl.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const [analyses, priorities, depts, people] = await Promise.all([
    lna.listAnalyses(db, ctx),
    can(ctx, "lna.manage_org") ? lna.learningPriorities(db, ctx) : Promise.resolve(null),
    listDepartments(db, ctx),
    listEmployees(db, ctx),
  ]);
  const scopes = can(ctx, "lna.manage_org") ? (["organizational", "departmental", "individual"] as const) : (["individual"] as const);

  return (
    <AppShell title={tl.title} subtitle={tl.subtitle}>
      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>{tl.analyses}</CardTitle>
            <ApiFormDisclosure
              trigger={tl.newAnalysis}
              variant="primary"
              path="lna"
              submitLabel={t.common.create}
              fields={[
                { name: "scope", label: tl.scope, type: "select", required: true, options: scopes.map((s) => ({ value: s, label: t.enums.lnaScope[s] })) },
                { name: "title", label: t.common.title, required: true },
                { name: "departmentId", label: t.common.department, type: "select", options: depts.map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) })) },
                {
                  name: "employeeId",
                  label: t.common.employee,
                  type: "select",
                  options: people.filter((p) => p.id !== ctx.employeeId).map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) })),
                },
                { name: "strategicContext", label: tl.strategicContext, type: "textarea" },
              ]}
            />
          </CardHeader>
          <CardContent className="space-y-2">
            {analyses.length === 0 && <EmptyState>{tl.empty}</EmptyState>}
            {analyses.map((a) => (
              <Link key={a.id} href={`/lna/${a.id}`} className="block rounded-lg border border-bg-border p-3 hover:bg-bg-elevated/40 transition-colors">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-fg">{a.title}</span>
                  <StatusBadge status={a.status} label={t.enums.lnaStatus[a.status]} />
                  <span className="text-[11px] text-fg-subtle">{t.enums.lnaScope[a.scope]}</span>
                </div>
                <div className="mt-1 text-[11px] text-fg-muted">
                  {a.scope === "individual" ? loc(locale, a.employeeName, a.employeeNameAr) : loc(locale, a.departmentName, a.departmentNameAr)}
                  {" — "}
                  {formatDate(locale, a.createdAt)}
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>

        {priorities && (
          <Card className="xl:col-span-2">
            <CardHeader>
              <div>
                <CardTitle>{tl.priorities}</CardTitle>
                <CardDescription>{tl.prioritiesHint}</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {priorities.length === 0 && <EmptyState>{tl.prioritiesEmpty}</EmptyState>}
              {priorities.slice(0, 10).map((p) => (
                <div key={p.competencyId ?? "none"} className="flex items-center justify-between gap-3 rounded-lg border border-bg-border px-3 py-2">
                  <div>
                    <div className="text-[13px] text-fg">{loc(locale, p.competencyName, p.competencyNameAr) || t.common.none}</div>
                    <div className="text-[11px] text-fg-subtle">{fmt(tl.affected, { count: formatNumber(locale, p.headcount) })}</div>
                    {p.programs.length > 0 && (
                      <div className="text-[11px] text-fg-muted">
                        {t.learning.tabs.catalog}: {p.programs.map((x) => loc(locale, x.title, x.titleAr)).join(t.dir === "rtl" ? "، " : ", ")}
                      </div>
                    )}
                  </div>
                  <StatusBadge status={p.band} label={`${t.enums.priority[p.band]} ${formatNumber(locale, p.maxPriority)}`} />
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
