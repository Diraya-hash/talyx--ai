import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Stat, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { fmt, formatDate, formatNumber, loc } from "@/lib/i18n";
import { nextCycleStatus, type CycleStatus } from "@/domain/performance";
import { pageContext, can } from "@/server/page";
import * as perf from "@/server/services/performance";
import { listDepartments, listEmployees } from "@/server/services/org";
import { cn } from "@/lib/utils";

export default async function PerformancePage(props: { searchParams: Promise<{ cycle?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const cycles = await perf.listCycles(db, ctx);
  const cycle =
    cycles.find((c) => c.id === searchParams.cycle) ?? cycles.find((c) => c.status !== "closed" && c.status !== "draft") ?? cycles[0];
  const tp = t.performance;

  if (!cycle) {
    return (
      <AppShell title={tp.title} subtitle={tp.subtitle}>
        <EmptyState>{tp.noCycles}</EmptyState>
        {can(ctx, "cycle.manage") && <div className="mt-4"><NewCycle t={t} /></div>}
      </AppShell>
    );
  }

  const [tree, reviews, analytics, pips, depts, people] = await Promise.all([
    perf.goalTree(db, ctx, cycle.id),
    perf.listReviews(db, ctx, cycle.id),
    can(ctx, "review.view_team") ? perf.cycleAnalytics(db, ctx, cycle.id) : Promise.resolve(null),
    perf.listImprovementPlans(db, ctx),
    listDepartments(db, ctx),
    listEmployees(db, ctx),
  ]);
  const next = nextCycleStatus(cycle.status as CycleStatus);
  const orgGoals = tree.filter((g) => g.level === "organization");
  const deptGoals = tree.filter((g) => g.level === "department");
  const indGoals = tree.filter((g) => g.level === "individual");
  const deptName = (id: string | null) => {
    const d = depts.find((x) => x.id === id);
    return d ? loc(locale, d.name, d.nameAr) : "";
  };
  const personName = (id: string | null) => {
    const p = people.find((x) => x.id === id);
    return p ? loc(locale, p.fullName, p.fullNameAr) : "";
  };

  const levelOptions = [
    ...(can(ctx, "goal.manage_org") ? [{ value: "organization", label: t.enums.goalLevel.organization }] : []),
    ...(can(ctx, "goal.manage_department") ? [{ value: "department", label: t.enums.goalLevel.department }] : []),
    { value: "individual", label: t.enums.goalLevel.individual },
  ];

  return (
    <AppShell title={tp.title} subtitle={tp.subtitle} breadcrumb={tp.cycle}>
      {/* Cycle bar */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        {cycles.map((c) => (
          <Link
            key={c.id}
            href={`/performance?cycle=${c.id}`}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors",
              c.id === cycle.id ? "border-accent/40 bg-accent-subtle text-accent-fg" : "border-bg-border text-fg-muted hover:bg-bg-surface"
            )}
          >
            {c.name}
          </Link>
        ))}
        <StatusBadge status={cycle.status} label={t.enums.cycleStatus[cycle.status]} />
        <span className="text-[11px] text-fg-subtle">
          {formatDate(locale, cycle.periodStart)} – {formatDate(locale, cycle.periodEnd)}
        </span>
        <div className="ms-auto flex items-center gap-2">
          {can(ctx, "cycle.manage") && next && (
            <ApiButton path={`cycles/${cycle.id}/advance`} label={fmt(tp.advance, { status: t.enums.cycleStatus[next] })} confirm={tp.advanceConfirm} />
          )}
          {can(ctx, "cycle.manage") && <NewCycle t={t} />}
        </div>
      </div>

      {analytics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <Stat label={tp.completion} value={`${formatNumber(locale, analytics.completion)}%`} hint={`${analytics.byStatus.finalized ?? 0} / ${analytics.total}`} />
          <Stat label={tp.mean} value={analytics.mean != null ? formatNumber(locale, analytics.mean, 2) : "—"} hint={`1–${cycle.ratingScaleMax}`} />
          <Stat label={tp.calibrationChanges} value={formatNumber(locale, analytics.calibrationChanges)} hint={fmt(tp.calibrationMoves, { up: analytics.calibrationMovedUp, down: analytics.calibrationMovedDown })} />
          <div className="rounded-xl border border-bg-border bg-bg-surface p-4 shadow-card">
            <div className="text-[11px] font-medium text-fg-subtle mb-2">{tp.distribution}</div>
            <div className="flex items-end gap-1.5 h-12" aria-label={tp.distribution}>
              {analytics.distribution.map((d) => (
                <div key={d.rating} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full rounded-sm bg-accent/70" style={{ height: `${Math.max(4, d.share * 48)}px` }} title={`${d.rating}: ${d.count}`} />
                  <span className="text-[10px] font-mono text-fg-subtle">{formatNumber(locale, d.rating)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Goal cascade */}
        <Card className="xl:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>{tp.goals}</CardTitle>
              <CardDescription>{cycle.name}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {tree.length === 0 && <EmptyState>{tp.goalsEmpty}</EmptyState>}
            {orgGoals.map((og) => (
              <div key={og.id} className="rounded-xl border border-bg-border">
                <GoalRow goal={og} t={t} locale={locale} label={t.enums.goalLevel.organization} />
                <div className="border-t border-bg-border ps-4">
                  {deptGoals
                    .filter((d) => d.parentGoalId === og.id)
                    .map((dg) => (
                      <div key={dg.id} className="border-b border-bg-border last:border-b-0">
                        <GoalRow goal={dg} t={t} locale={locale} label={deptName(dg.departmentId)} />
                        <div className="ps-4 pb-2">
                          {indGoals
                            .filter((g) => g.parentGoalId === dg.id)
                            .map((g) => (
                              <GoalRow key={g.id} goal={g} t={t} locale={locale} label={`${personName(g.employeeId)} (${formatNumber(locale, g.weight)}%)`} compact />
                            ))}
                        </div>
                      </div>
                    ))}
                  {indGoals
                    .filter((g) => g.parentGoalId === og.id)
                    .map((g) => (
                      <GoalRow key={g.id} goal={g} t={t} locale={locale} label={personName(g.employeeId)} compact />
                    ))}
                </div>
              </div>
            ))}
            {cycle.status !== "closed" && (
              <ApiFormDisclosure
                trigger={tp.addGoal}
                path="goals"
                submitLabel={t.common.create}
                extra={{ cycleId: cycle.id }}
                fields={[
                  { name: "level", label: tp.goalLevel, type: "select", required: true, options: levelOptions },
                  {
                    name: "parentGoalId",
                    label: tp.alignTo,
                    type: "select",
                    options: [...orgGoals, ...deptGoals].map((g) => ({ value: g.id, label: `${t.enums.goalLevel[g.level]}: ${g.title}` })),
                  },
                  { name: "title", label: t.common.title, required: true, wide: true },
                  { name: "departmentId", label: t.common.department, type: "select", options: depts.map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) })) },
                  { name: "employeeId", label: t.common.employee, type: "select", options: people.map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) })) },
                  { name: "weight", label: tp.weight, type: "number", min: 0, max: 100 },
                  { name: "dueDate", label: t.common.dueDate, type: "date" },
                ]}
              />
            )}
          </CardContent>
        </Card>

        {/* Reviews */}
        <div className="xl:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{tp.reviews}</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {reviews.length === 0 ? (
                <div className="p-5"><EmptyState>{tp.reviewsEmpty}</EmptyState></div>
              ) : (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-bg-border text-start text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                      <th className="px-4 py-2 text-start font-semibold">{t.common.employee}</th>
                      <th className="px-2 py-2 text-start font-semibold">{t.common.status}</th>
                      <th className="px-4 py-2 text-end font-semibold">{tp.final}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviews.map((r) => (
                      <tr key={r.id} className="border-b border-bg-border last:border-0 hover:bg-bg-elevated/40">
                        <td className="px-4 py-2">
                          <Link href={`/performance/reviews/${r.id}`} className="font-medium text-fg hover:text-accent">
                            {loc(locale, r.fullName, r.fullNameAr)}
                          </Link>
                        </td>
                        <td className="px-2 py-2">
                          <StatusBadge status={r.status} label={t.enums.reviewStatus[r.status]} />
                        </td>
                        <td className="px-4 py-2 text-end font-mono text-fg-muted">
                          {r.finalRating != null ? formatNumber(locale, r.finalRating, 2) : r.calculatedRating != null ? `(${formatNumber(locale, r.calculatedRating, 2)})` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tp.improvementPlans}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pips.length === 0 && <EmptyState>{tp.pipEmpty}</EmptyState>}
              {pips.map((p) => (
                <div key={p.id} className="rounded-lg border border-bg-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/people/${p.employeeId}`} className="text-[13px] font-medium text-fg hover:text-accent">
                      {loc(locale, p.fullName, p.fullNameAr)}
                    </Link>
                    <StatusBadge status={p.status} label={t.enums.pipStatus[p.status]} />
                  </div>
                  <p className="mt-1 text-[12px] text-fg-muted">{p.reason}</p>
                  <ul className="mt-2 space-y-1">
                    {p.objectives.map((o) => (
                      <li key={o.id} className="text-[11px] text-fg-muted">
                        <span className="text-fg">{o.objective}</span> — {o.successCriteria} ({formatDate(locale, o.dueDate)})
                      </li>
                    ))}
                  </ul>
                  {can(ctx, "pip.manage") && p.employeeId !== ctx.employeeId && (p.status === "active" || p.status === "draft") && (
                    <div className="mt-3">
                      <ApiFormDisclosure
                        trigger={t.common.actions}
                        path={`improvement-plans/${p.id}/close`}
                        submitLabel={t.common.save}
                        fields={[
                          {
                            name: "status",
                            label: t.common.status,
                            type: "select",
                            required: true,
                            options: (["completed_successful", "completed_unsuccessful", "cancelled"] as const).map((s) => ({ value: s, label: t.enums.pipStatus[s] })),
                          },
                          { name: "outcomeNote", label: t.common.note, type: "textarea", required: true },
                        ]}
                      />
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

type GoalNode = Awaited<ReturnType<typeof perf.goalTree>>[number];

function GoalRow({ goal, t, locale, label, compact }: { goal: GoalNode; t: import("@/lib/i18n").Dictionary; locale: "en" | "ar"; label: string; compact?: boolean }) {
  return (
    <div className={cn("px-4", compact ? "py-2" : "py-3")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{label}</span>
        <StatusBadge status={goal.status} label={t.enums.goalStatus[goal.status]} />
      </div>
      <div className={cn("text-fg font-medium tracking-tight", compact ? "text-[12px]" : "text-[13px]")}>{goal.title}</div>
      <div className="mt-1.5">
        <ApiFormDisclosure
          trigger={t.performance.addKpi}
          variant="ghost"
          path="kpis"
          submitLabel={t.common.create}
          extra={{ goalId: goal.id }}
          fields={[
            { name: "name", label: t.performance.kpi, required: true, wide: true },
            { name: "unit", label: t.performance.unit, required: true },
            {
              name: "direction",
              label: t.performance.direction,
              type: "select",
              required: true,
              defaultValue: "higher_is_better",
              options: [
                { value: "higher_is_better", label: t.performance.higherIsBetter },
                { value: "lower_is_better", label: t.performance.lowerIsBetter },
              ],
            },
            { name: "baseline", label: t.performance.baseline, type: "number" },
            { name: "target", label: t.performance.target, type: "number", required: true },
          ]}
        />
      </div>
      {goal.kpis.map((k) => (
        <div key={k.id} className="mt-2 rounded-lg bg-bg-elevated/50 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium text-fg">{k.name}</span>
            <span className="text-fg-muted">
              {t.performance.target}: <span className="font-mono">{formatNumber(locale, k.target, 2)} {k.unit}</span>
            </span>
            <span className="text-fg-muted">
              {t.performance.actual}: <span className="font-mono">{k.latestActual != null ? `${formatNumber(locale, k.latestActual, 2)} ${k.unit}` : "—"}</span>
            </span>
            {k.achievement != null && (
              <StatusBadge status={k.achievement >= 100 ? "completed" : k.achievement >= 80 ? "medium" : "high"} label={`${formatNumber(locale, k.achievement)}%`} />
            )}
          </div>
          <div className="mt-2">
            <ApiFormDisclosure
              trigger={t.performance.recordActual}
              variant="ghost"
              path={`kpis/${k.id}/measurements`}
              submitLabel={t.common.save}
              fields={[
                { name: "periodStart", label: t.performance.periodStart, type: "date", required: true },
                { name: "periodEnd", label: t.performance.periodEnd, type: "date", required: true },
                { name: "actual", label: t.performance.actual, type: "number", required: true },
                { name: "note", label: t.common.note },
              ]}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function NewCycle({ t }: { t: import("@/lib/i18n").Dictionary }) {
  const tp = t.performance;
  return (
    <ApiFormDisclosure
      trigger={tp.newCycle}
      path="cycles"
      submitLabel={t.common.create}
      fields={[
        { name: "name", label: tp.cycleName, required: true, wide: true },
        { name: "periodStart", label: tp.periodStart, type: "date", required: true },
        { name: "periodEnd", label: tp.periodEnd, type: "date", required: true },
        { name: "goalsWeight", label: tp.goalsWeight, type: "number", min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
      ]}
    />
  );
}
