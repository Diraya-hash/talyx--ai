import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Stat, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { formatNumber, loc } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import * as succ from "@/server/services/succession";
import { listEmployees } from "@/server/services/org";

export default async function SuccessionPage() {
  const { ctx, db, t, locale } = await pageContext();
  const ts = t.succession;
  if (!can(ctx, "succession.view")) {
    return (
      <AppShell title={ts.title} subtitle={ts.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const [overview, people] = await Promise.all([succ.successionOverview(db, ctx), listEmployees(db, ctx)]);
  const { summary, positions, levels } = overview;
  const levelOptions = levels.map((l) => ({ value: l.id, label: loc(locale, l.label, l.labelAr) }));
  const personOptions = people.filter((p) => p.id !== ctx.employeeId).map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) }));
  const sorted = [...positions].sort(
    (a, b) => Number(b.criticality?.isCritical ?? false) - Number(a.criticality?.isCritical ?? false) || (b.criticality?.score ?? 0) - (a.criticality?.score ?? 0)
  );
  const manage = can(ctx, "succession.manage");

  return (
    <AppShell title={ts.title} subtitle={ts.subtitle}>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat label={ts.criticalPositions} value={formatNumber(locale, summary.criticalPositions)} />
        <Stat
          label={ts.coverage}
          value={summary.coverageRate != null ? `${formatNumber(locale, summary.coverageRate)}%` : "—"}
          hint={`${formatNumber(locale, summary.criticalWithReadyNow)} / ${formatNumber(locale, summary.criticalPositions)}`}
          tone={summary.coverageRate != null && summary.coverageRate < 50 ? "warning" : undefined}
        />
        <Stat label={ts.atRisk} value={formatNumber(locale, summary.atRisk)} tone={summary.atRisk > 0 ? "danger" : "success"} />
        <Stat label={ts.pending} value={formatNumber(locale, summary.pendingDecisions)} />
      </div>

      <div className="space-y-4">
        {sorted.map((row) => (
          <Card key={row.position.id} data-testid="succession-position">
            <CardHeader className="items-start">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{loc(locale, row.position.title, row.position.titleAr)}</CardTitle>
                  {row.criticality?.isCritical && <StatusBadge status="critical" label={ts.critical} />}
                  {row.plan && <StatusBadge status={row.risk.level} label={`${ts.risk}: ${t.enums.risk[row.risk.level]}`} />}
                </div>
                <CardDescription>
                  {loc(locale, row.departmentName, row.departmentNameAr)} — {ts.incumbent}:{" "}
                  {row.incumbent ? (
                    <Link href={`/people/${row.incumbent.id}`} className="text-fg hover:text-accent">
                      {loc(locale, row.incumbent.fullName, row.incumbent.fullNameAr)}
                    </Link>
                  ) : (
                    ts.vacant
                  )}
                </CardDescription>
                {row.plan && row.risk.reasons.length > 0 && <p className="mt-1 text-[11px] text-fg-subtle">{row.risk.reasons.map((r) => ts.reasons[r]).join(" ")}</p>}
              </div>
              <div className="text-end text-[11px] text-fg-muted shrink-0">
                <div>
                  {ts.criticality}: <span className="font-mono text-fg">{row.criticality ? formatNumber(locale, row.criticality.score, 2) : ts.notAssessed}</span>
                </div>
                {manage && (
                  <div className="mt-1">
                    <ApiFormDisclosure
                      trigger={ts.assessCriticality}
                      variant="ghost"
                      path={`positions/${row.position.id}/criticality`}
                      submitLabel={t.common.save}
                      fields={[
                        { name: "strategicImpact", label: ts.strategicImpact, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: row.criticality?.strategicImpact },
                        { name: "talentScarcity", label: ts.talentScarcity, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: row.criticality?.talentScarcity },
                        { name: "vacancyRisk", label: ts.vacancyRisk, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: row.criticality?.vacancyRisk },
                        { name: "timeToFill", label: ts.timeToFill, type: "number", required: true, min: 1, max: 5, step: 1, defaultValue: row.criticality?.timeToFill },
                        { name: "rationale", label: ts.rationale, type: "textarea", required: true },
                      ]}
                    />
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {!row.plan ? (
                manage ? (
                  <ApiButton path="succession/plans" body={{ positionId: row.position.id }} label={ts.createPlan} variant="secondary" />
                ) : (
                  <EmptyState>{ts.noSuccessors}</EmptyState>
                )
              ) : (
                <div className="space-y-3">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{ts.successors}</div>
                  {row.successors.length === 0 && <EmptyState>{ts.noSuccessors}</EmptyState>}
                  {row.successors.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-bg-border px-3 py-2">
                      <Link href={`/people/${s.employeeId}`} className="text-[13px] font-medium text-fg hover:text-accent">
                        {loc(locale, s.fullName, s.fullNameAr)}
                      </Link>
                      <StatusBadge status={s.readiness?.countsAsReadyNow ? "approved" : s.readiness?.countsAsCoverage ? "in_progress" : "draft"} label={loc(locale, s.readiness?.label, s.readiness?.labelAr)} />
                      <StatusBadge status={s.status} label={t.enums.nominationStatus[s.status]} />
                      <span className="text-[11px] text-fg-muted flex-1 min-w-[12rem]">{s.evidence}</span>
                      {can(ctx, "succession.decide") && s.status === "nominated" && s.nominatedBy !== ctx.userId && (
                        <>
                          <ApiButton path={`succession/nominations/${s.id}/decide`} body={{ decision: "approved", note: "Approved by the talent committee." }} label={t.common.approve} variant="secondary" />
                          <ApiButton path={`succession/nominations/${s.id}/decide`} body={{ decision: "rejected", note: "Not approved by the talent committee." }} label={t.common.reject} variant="ghost" />
                        </>
                      )}
                      {manage && (s.status === "nominated" || s.status === "approved") && (
                        <ApiFormDisclosure
                          trigger={ts.reassess}
                          variant="ghost"
                          path={`succession/nominations/${s.id}/readiness`}
                          submitLabel={t.common.save}
                          columns={1}
                          fields={[
                            { name: "readinessLevelId", label: ts.readiness, type: "select", required: true, options: levelOptions, defaultValue: s.readinessLevelId },
                            { name: "evidence", label: t.common.evidence, type: "textarea", required: true },
                          ]}
                        />
                      )}
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[12px] text-fg-muted">
                    <span>
                      {ts.emergency}:{" "}
                      <span className="text-fg">
                        {row.emergencySuccessor ? loc(locale, row.emergencySuccessor.fullName, row.emergencySuccessor.fullNameAr) : ts.emergencyNone}
                      </span>
                    </span>
                  </div>
                  {manage && (
                    <div className="flex flex-wrap gap-2">
                      <ApiFormDisclosure
                        trigger={ts.nominate}
                        path={`succession/plans/${row.plan.id}/nominate`}
                        submitLabel={ts.nominate}
                        fields={[
                          {
                            name: "employeeId",
                            label: t.common.employee,
                            type: "select",
                            required: true,
                            options: personOptions.filter((p) => p.value !== row.incumbent?.id && !row.successors.some((s) => s.employeeId === p.value)),
                          },
                          { name: "readinessLevelId", label: ts.readiness, type: "select", required: true, options: levelOptions },
                          { name: "evidence", label: t.common.evidence, type: "textarea", required: true },
                        ]}
                      />
                      <ApiFormDisclosure
                        trigger={ts.setEmergency}
                        variant="ghost"
                        path={`succession/plans/${row.plan.id}/emergency`}
                        submitLabel={t.common.save}
                        columns={1}
                        fields={[
                          { name: "employeeId", label: t.common.employee, type: "select", required: true, options: personOptions },
                          { name: "notes", label: t.common.note, type: "textarea" },
                        ]}
                      />
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{ts.readinessScale}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {levels.map((l) => (
            <StatusBadge key={l.id} status={l.countsAsReadyNow ? "approved" : l.countsAsCoverage ? "in_progress" : "draft"} label={loc(locale, l.label, l.labelAr)} />
          ))}
        </CardContent>
      </Card>
    </AppShell>
  );
}
