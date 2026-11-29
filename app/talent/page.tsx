import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { BOX_LABELS } from "@/domain/talent";
import { fmt, formatNumber, loc } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import * as talent from "@/server/services/talent";
import { listEmployees } from "@/server/services/org";

export default async function TalentPage() {
  const { ctx, db, t, locale } = await pageContext();
  const tt = t.talent;
  if (!can(ctx, "talent.view")) {
    return (
      <AppShell title={tt.title} subtitle={tt.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const [pools, grid, people] = await Promise.all([talent.listPools(db, ctx), talent.talentGrid(db, ctx), listEmployees(db, ctx)]);
  const others = people.filter((p) => p.id !== ctx.employeeId);
  const framework = grid.framework;
  const approvedFor = (boxes: number[]) =>
    grid.placements.filter((p) => boxes.length === 0 || boxes.includes(p.box));

  return (
    <AppShell title={tt.title} subtitle={tt.subtitle}>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-fg">{tt.pools}</h2>
            {can(ctx, "pool.manage") && (
              <ApiFormDisclosure
                trigger={t.common.create}
                path="talent/pools"
                submitLabel={t.common.create}
                numberList={["eligibleBoxes"]}
                fields={[
                  { name: "name", label: t.common.title, required: true },
                  { name: "nameAr", label: `${t.common.title} (AR)` },
                  { name: "eligibleBoxes", label: fmt(tt.eligible, { boxes: "1–9" }), required: true, hint: "8, 9" },
                  { name: "description", label: t.common.description, type: "textarea" },
                ]}
              />
            )}
          </div>
          {pools.length === 0 && <EmptyState>{tt.poolsEmpty}</EmptyState>}
          {pools.map((pool) => (
            <Card key={pool.id}>
              <CardHeader>
                <div>
                  <CardTitle>{loc(locale, pool.name, pool.nameAr)}</CardTitle>
                  <CardDescription>
                    {pool.description} — {fmt(tt.eligible, { boxes: pool.eligibleBoxes.map((b) => formatNumber(locale, b)).join(", ") })}
                  </CardDescription>
                </div>
                <span className="text-[11px] text-fg-subtle shrink-0">{fmt(tt.members, { count: formatNumber(locale, pool.approvedCount) })}</span>
              </CardHeader>
              <CardContent className="space-y-2">
                {pool.members.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-bg-border px-3 py-2">
                    <Link href={`/people/${m.employeeId}`} className="text-[13px] font-medium text-fg hover:text-accent">
                      {loc(locale, m.fullName, m.fullNameAr)}
                    </Link>
                    <StatusBadge status={m.status} label={t.enums.poolStatus[m.status]} />
                    <span className="text-[11px] text-fg-muted flex-1 min-w-[12rem]">{m.justification}</span>
                    {can(ctx, "pool.manage") && m.status === "nominated" && m.nominatedBy !== ctx.userId && (
                      <>
                        <ApiButton path={`talent/pool-members/${m.id}/decide`} body={{ decision: "approved", note: "Approved in talent review." }} label={t.common.approve} variant="secondary" />
                        <ApiButton path={`talent/pool-members/${m.id}/decide`} body={{ decision: "rejected", note: "Not approved in talent review." }} label={t.common.reject} variant="ghost" />
                      </>
                    )}
                  </div>
                ))}
                {can(ctx, "pool.nominate") && (
                  <ApiFormDisclosure
                    trigger={tt.nominate}
                    variant="ghost"
                    path={`talent/pools/${pool.id}/nominate`}
                    submitLabel={tt.nominate}
                    columns={1}
                    fields={[
                      {
                        name: "employeeId",
                        label: t.common.employee,
                        type: "select",
                        required: true,
                        options: approvedFor(pool.eligibleBoxes)
                          .filter((p) => !pool.members.some((m) => m.employeeId === p.employeeId && m.status !== "rejected" && m.status !== "removed"))
                          .map((p) => ({ value: p.employeeId, label: `${loc(locale, p.fullName, p.fullNameAr)} (${tt.box} ${p.box}: ${BOX_LABELS[p.box][locale]})` })),
                      },
                      { name: "justification", label: tt.justification, type: "textarea", required: true },
                    ]}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{tt.assess}</CardTitle>
                <CardDescription>{tt.assessHint}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {!framework ? (
                <EmptyState>{tt.frameworkEmpty}</EmptyState>
              ) : (
                <ApiFormDisclosure
                  trigger={tt.assess}
                  variant="primary"
                  path="talent/assessments"
                  submitLabel={t.common.submit}
                  columns={1}
                  nest={[{ prefix: "c_", into: "criteriaRatings" }]}
                  fields={[
                    { name: "employeeId", label: t.common.employee, type: "select", required: true, options: others.map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) })) },
                    ...framework.potentialCriteria.map((c) => ({
                      name: `c_${c.key}`,
                      label: `${loc(locale, c.label, c.labelAr)} (${formatNumber(locale, c.weight * 100)}%)`,
                      type: "number" as const,
                      required: true,
                      min: 1,
                      max: 5,
                      step: 1,
                    })),
                    { name: "flightRisk", label: tt.flightRisk, type: "select", required: true, options: (["low", "medium", "high"] as const).map((r) => ({ value: r, label: t.enums.risk[r] })) },
                    { name: "impactOfLoss", label: tt.impactOfLoss, type: "select", required: true, options: (["low", "medium", "high"] as const).map((r) => ({ value: r, label: t.enums.risk[r] })) },
                    { name: "rationale", label: tt.rationale, type: "textarea", required: true },
                  ]}
                />
              )}
            </CardContent>
          </Card>

          {framework && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>{tt.framework}</CardTitle>
                  <CardDescription>{framework.name}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-[12px]">
                <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{tt.criteria}</div>
                {framework.potentialCriteria.map((c) => (
                  <div key={c.key} className="flex justify-between">
                    <span className="text-fg">{loc(locale, c.label, c.labelAr)}</span>
                    <span className="font-mono text-fg-muted">{formatNumber(locale, c.weight * 100)}%</span>
                  </div>
                ))}
                <p className="pt-2 text-[11px] text-fg-subtle">
                  {fmt(tt.thresholds, { pm: framework.performanceMediumMin, ph: framework.performanceHighMin, qm: framework.potentialMediumMin, qh: framework.potentialHighMin })}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
