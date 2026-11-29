import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { EmptyState, Stat, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure, type FieldSpec } from "@/components/workflow/api-form";
import { fmt, formatDate, formatNumber, loc, type Dictionary, type Locale } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import type { Ctx } from "@/server/context";
import type { DB } from "@/db/client";
import * as learn from "@/server/services/learning";
import { listCompetencies, listEmployees, listPositions } from "@/server/services/org";
import { cn } from "@/lib/utils";

const TABS = ["mine", "team", "catalog", "paths", "effectiveness"] as const;
type Tab = (typeof TABS)[number];
type P = { db: DB; ctx: Ctx; t: Dictionary; locale: Locale };

export default async function LearningPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const tl = t.learning;
  const tabs = TABS.filter((k) => (k === "team" || k === "effectiveness" ? can(ctx, "learning.analytics") : k === "mine" ? !!ctx.employeeId : true));
  const tab: Tab = tabs.includes(searchParams.tab as Tab) ? (searchParams.tab as Tab) : tabs[0];
  const p = { db, ctx, t, locale };
  return (
    <AppShell title={tl.title} subtitle={tl.subtitle}>
      <nav className="mb-6 flex flex-wrap gap-2">
        {tabs.map((k) => (
          <Link
            key={k}
            href={`/learning?tab=${k}`}
            className={cn("rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors", k === tab ? "border-accent/40 bg-accent-subtle text-accent-fg" : "border-bg-border text-fg-muted hover:bg-bg-surface")}
          >
            {tl.tabs[k]}
          </Link>
        ))}
      </nav>
      {tab === "mine" && <EnrollmentList {...p} employeeId={ctx.employeeId!} />}
      {tab === "team" && <TeamTab {...p} />}
      {tab === "catalog" && <CatalogTab {...p} />}
      {tab === "paths" && <PathsTab {...p} />}
      {tab === "effectiveness" && <EffectivenessTab {...p} />}
    </AppShell>
  );
}

/** Enrollment cards with activity checklist, completion and evaluations. Reused for one employee or a team. */
async function EnrollmentList({ db, ctx, t, locale, employeeId }: P & { employeeId?: string }) {
  const list = await learn.listEnrollments(db, ctx, employeeId);
  const tl = t.learning;
  if (list.length === 0) return <EmptyState>{tl.noEnrollments}</EmptyState>;
  return (
    <div className="space-y-4" data-testid="enrollments">
      {list.map((e) => {
        const isLearner = e.employeeId === ctx.employeeId;
        const open = e.status === "enrolled" || e.status === "in_progress";
        const levelsDone = new Set(e.evaluations.map((v) => v.level));
        const canLevel = (lvl: number) =>
          e.status === "completed" && (lvl === 1 ? isLearner : lvl === 3 ? !isLearner && ctx.role !== "employee" : ctx.role === "admin" || ctx.role === "hrbp");
        return (
          <Card key={e.id} data-testid="enrollment">
            <CardHeader className="items-start">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{loc(locale, e.programTitle, e.programTitleAr)}</CardTitle>
                  <StatusBadge status={e.status === "enrolled" ? "submitted" : e.status} label={tl.status[e.status]} />
                </div>
                <CardDescription>
                  {!employeeId && <span className="text-fg">{loc(locale, e.fullName, e.fullNameAr)} — </span>}
                  {tl.source[e.source]}
                  {e.dueDate && ` — ${fmt(tl.due, { date: formatDate(locale, e.dueDate) })}`}
                  {e.devActionId && ` — ${tl.linkedAction}`}
                </CardDescription>
              </div>
              <span className="font-mono text-[12px] text-fg-muted">{formatNumber(locale, e.progress.percent)}%</span>
            </CardHeader>
            <CardContent className="space-y-3">
              <Progress value={e.status === "completed" ? 100 : e.progress.percent} />
              <ul className="space-y-1.5">
                {e.activities.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span className={cn("h-2 w-2 rounded-full", a.done ? "bg-success" : "bg-bg-border-strong")} aria-hidden />
                    <span className={cn("text-fg", a.done && "text-fg-muted line-through")}>{loc(locale, a.title, a.titleAr)}</span>
                    <span className="text-fg-subtle">
                      {tl.activityType[a.activityType]}
                      {a.durationHours != null && `, ${fmt(tl.hours, { n: formatNumber(locale, a.durationHours) })}`}
                      {!a.required && `, ${tl.optional}`}
                    </span>
                    {open && !a.done && (
                      a.activityType === "assessment" ? (
                        <ApiFormDisclosure trigger={tl.markDone} variant="ghost" path={`learning/enrollments/${e.id}/activities`} submitLabel={tl.markDone} columns={1} extra={{ activityId: a.id }} fields={[{ name: "score", label: tl.score, type: "number", min: 0, max: 100 }]} />
                      ) : (
                        <ApiButton path={`learning/enrollments/${e.id}/activities`} body={{ activityId: a.id }} label={tl.markDone} variant="ghost" />
                      )
                    )}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                {open && e.progress.required === 0 && (!isLearner || ctx.role === "admin" || ctx.role === "hrbp") && (
                  <ApiFormDisclosure trigger={tl.complete} variant="secondary" path={`learning/enrollments/${e.id}/complete`} submitLabel={tl.complete} columns={1} fields={[{ name: "note", label: t.common.note, type: "textarea", required: true }]} />
                )}
                {open && (
                  <ApiFormDisclosure trigger={tl.withdraw} variant="ghost" path={`learning/enrollments/${e.id}/withdraw`} submitLabel={tl.withdraw} columns={1} fields={[{ name: "reason", label: t.common.reason, type: "textarea", required: true }]} />
                )}
                {[1, 2, 3, 4].filter((l) => canLevel(l) && !levelsDone.has(l)).map((lvl) => (
                  <ApiFormDisclosure
                    key={lvl}
                    trigger={`${tl.evaluate}: ${tl.level[String(lvl) as "1"]}`}
                    variant="ghost"
                    path={`learning/enrollments/${e.id}/evaluations`}
                    submitLabel={t.common.save}
                    extra={{ level: lvl }}
                    fields={evaluationFields(lvl, t)}
                  />
                ))}
              </div>
              {e.evaluations.length > 0 && (
                <ul className="space-y-1 border-s-2 border-bg-border ps-3">
                  {e.evaluations.map((v) => (
                    <li key={v.id} className="text-[11px] text-fg-muted">
                      <span className="font-medium text-fg">{tl.level[String(v.level) as "1"]}</span>
                      {v.rating != null && `: ${formatNumber(locale, v.rating)}/5`}
                      {v.preScore != null && v.postScore != null && `: ${formatNumber(locale, v.preScore)} → ${formatNumber(locale, v.postScore)}`}
                      {v.comment && ` — ${v.comment}`}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function evaluationFields(level: number, t: Dictionary): FieldSpec[] {
  const tl = t.learning;
  if (level === 2) return [{ name: "preScore", label: tl.preScore, type: "number", required: true, min: 0, max: 100 }, { name: "postScore", label: tl.postScore, type: "number", required: true, min: 0, max: 100 }];
  const base: FieldSpec[] = [
    ...(level !== 4 ? [{ name: "rating", label: `${t.common.rating} (1–5)`, type: "number" as const, required: true, min: 1, max: 5, step: 1 }] : []),
    { name: "comment", label: tl.levelHint[String(level) as "1"], type: "textarea", required: level !== 1 },
  ];
  if (level === 3) base.push({ name: "competencyLevel", label: tl.competencyLevel, type: "number", min: 1, max: 5, step: 1 });
  return base;
}

async function TeamTab(p: P) {
  const { db, ctx, t, locale } = p;
  const [stats, programs, people] = await Promise.all([learn.learningAnalytics(db, ctx), learn.listPrograms(db, ctx), listEmployees(db, ctx)]);
  const tl = t.learning;
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Stat label={tl.participation} value={`${formatNumber(locale, stats.headcount ? Math.round((stats.participants / stats.headcount) * 100) : 0)}%`} hint={`${formatNumber(locale, stats.participants)} / ${formatNumber(locale, stats.headcount)}`} />
        <Stat label={tl.completionRate} value={stats.completionRate != null ? `${formatNumber(locale, stats.completionRate)}%` : "—"} hint={fmt(tl.completedCount, { n: formatNumber(locale, stats.completed) })} />
        <Stat label={tl.hoursCompleted} value={formatNumber(locale, stats.hours)} />
        <Stat label={tl.activeEnrollments} value={formatNumber(locale, stats.active)} />
      </div>
      <div className="mb-4">
        <ApiFormDisclosure
          trigger={tl.enrollFor}
          variant="primary"
          path="learning/enrollments"
          submitLabel={tl.enroll}
          fields={[
            { name: "employeeId", label: t.common.employee, type: "select", required: true, options: people.filter((x) => x.id !== ctx.employeeId).map((x) => ({ value: x.id, label: loc(locale, x.fullName, x.fullNameAr) })) },
            { name: "programId", label: tl.tabs.catalog, type: "select", required: true, options: programs.filter((x) => x.isActive).map((x) => ({ value: x.id, label: loc(locale, x.title, x.titleAr) })) },
            { name: "source", label: t.development.source, type: "select", required: true, defaultValue: "manager", options: (["manager", "lna", "performance", "succession", "idp"] as const).map((s) => ({ value: s, label: tl.source[s] })) },
            { name: "dueDate", label: t.common.dueDate, type: "date" },
          ]}
        />
      </div>
      <EnrollmentList {...p} />
    </>
  );
}

async function CatalogTab({ db, ctx, t, locale }: P) {
  const [programs, comps] = await Promise.all([learn.listPrograms(db, ctx), listCompetencies(db, ctx)]);
  const tl = t.learning;
  const manage = can(ctx, "learning.manage");
  const programFields = (x?: (typeof programs)[number]): FieldSpec[] => [
    { name: "title", label: t.common.title, required: true, defaultValue: x?.title },
    { name: "titleAr", label: t.admin.titleAr, defaultValue: x?.titleAr ?? "" },
    { name: "programType", label: tl.typeLabel, type: "select", required: true, defaultValue: x?.programType ?? "course", options: (Object.keys(tl.programType) as (keyof typeof tl.programType)[]).map((k) => ({ value: k, label: tl.programType[k] })) },
    { name: "modality", label: tl.modalityLabel, type: "select", required: true, defaultValue: x?.modality ?? "blended", options: (Object.keys(tl.modality) as (keyof typeof tl.modality)[]).map((k) => ({ value: k, label: tl.modality[k] })) },
    { name: "competencyId", label: tl.competency, type: "select", defaultValue: x?.competencyId ?? "", options: comps.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
    { name: "targetLevel", label: tl.targetLevel, type: "number", min: 1, max: 5, step: 1, defaultValue: x?.targetLevel ?? "" },
    { name: "durationHours", label: tl.durationLabel, type: "number", min: 0, defaultValue: x?.durationHours ?? "" },
    { name: "capacity", label: tl.capacity, type: "number", min: 1, step: 1, defaultValue: x?.capacity ?? "" },
    { name: "provider", label: tl.provider, defaultValue: x?.provider ?? "" },
    ...(x ? [{ name: "isActive", label: t.admin.active, type: "boolean" as const, defaultValue: String(x.isActive) }] : []),
    { name: "description", label: t.common.description, type: "textarea", defaultValue: x?.description ?? "" },
  ];
  return (
    <div className="space-y-4">
      {manage && <ApiFormDisclosure trigger={tl.newProgram} variant="primary" path="learning/programs" submitLabel={t.common.create} fields={programFields()} />}
      {programs.map((x) => (
        <Card key={x.id} className={cn(!x.isActive && "opacity-60")} data-testid="program">
          <CardHeader className="items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{loc(locale, x.title, x.titleAr)}</CardTitle>
                <StatusBadge status="info" label={tl.programType[x.programType]} />
              </div>
              <CardDescription>
                {x.competencyName && `${tl.competency}: ${loc(locale, x.competencyName, x.competencyNameAr)}${x.targetLevel ? ` → ${formatNumber(locale, x.targetLevel)}` : ""} — `}
                {x.durationHours != null && fmt(tl.hours, { n: formatNumber(locale, x.durationHours) })} — {fmt(tl.enrolledCount, { n: formatNumber(locale, x.activeEnrollments) })}, {fmt(tl.completedCount, { n: formatNumber(locale, x.completions) })}
                {x.capacity && ` (${tl.capacity} ${formatNumber(locale, x.capacity)})`}
              </CardDescription>
              {x.description && <p className="mt-1 text-[12px] text-fg-muted">{x.description}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {ctx.employeeId && x.isActive && <ApiButton path="learning/enrollments" body={{ employeeId: ctx.employeeId, programId: x.id, source: "self" }} label={tl.enroll} variant="secondary" />}
              {manage && <ApiFormDisclosure trigger={t.admin.edit} variant="ghost" method="PATCH" path={`learning/programs/${x.id}`} submitLabel={t.common.save} fields={programFields(x)} />}
            </div>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {x.activities.map((a) => (
              <div key={a.id} className="text-[12px] text-fg-muted">
                <span className="font-mono text-fg-subtle">{formatNumber(locale, a.sequence)}.</span> <span className="text-fg">{loc(locale, a.title, a.titleAr)}</span> — {tl.activityType[a.activityType]}
                {a.durationHours != null && `, ${fmt(tl.hours, { n: formatNumber(locale, a.durationHours) })}`}, {a.required ? tl.required : tl.optional}
              </div>
            ))}
            {manage && (
              <ApiFormDisclosure
                trigger={tl.addActivity}
                variant="ghost"
                path={`learning/programs/${x.id}/activities`}
                submitLabel={t.common.add}
                fields={[
                  { name: "title", label: t.common.title, required: true },
                  { name: "activityType", label: tl.activities, type: "select", required: true, options: (Object.keys(tl.activityType) as (keyof typeof tl.activityType)[]).map((k) => ({ value: k, label: tl.activityType[k] })) },
                  { name: "durationHours", label: tl.durationLabel, type: "number", min: 0 },
                  { name: "required", label: tl.required, type: "boolean", defaultValue: "true" },
                ]}
              />
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function PathsTab({ db, ctx, t, locale }: P) {
  const [paths, programs, positions, comps, people] = await Promise.all([learn.listPaths(db, ctx), learn.listPrograms(db, ctx), listPositions(db, ctx), listCompetencies(db, ctx), listEmployees(db, ctx)]);
  const tl = t.learning;
  const progName = (id: string) => loc(locale, programs.find((p) => p.id === id)?.title, programs.find((p) => p.id === id)?.titleAr);
  const progOpts = programs.filter((p) => p.isActive).map((p) => ({ value: p.id, label: loc(locale, p.title, p.titleAr) }));
  return (
    <div className="space-y-4">
      {can(ctx, "learning.manage") && (
        <ApiFormDisclosure
          trigger={tl.newPath}
          variant="primary"
          path="learning/paths"
          submitLabel={t.common.create}
          rows={[{ prefix: "pp_", into: "programRows", requiredKey: "id" }]}
          fields={[
            { name: "title", label: t.common.title, required: true },
            { name: "titleAr", label: t.admin.titleAr },
            { name: "targetPositionId", label: tl.targetPosition, type: "select", options: positions.map((p) => ({ value: p.id, label: loc(locale, p.title, p.titleAr) })) },
            { name: "competencyId", label: tl.competency, type: "select", options: comps.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
            ...[0, 1, 2, 3, 4].map((i) => ({ name: `pp_${i}_id`, label: `${tl.programsInOrder} ${i + 1}`, type: "select" as const, required: i === 0, options: progOpts, hint: i === 0 ? tl.pathProgramsHint : undefined })),
            { name: "description", label: t.common.description, type: "textarea" },
          ]}
        />
      )}
      {paths.length === 0 && <EmptyState>{t.common.emptyTitle}</EmptyState>}
      {paths.map((path) => (
        <Card key={path.id}>
          <CardHeader className="items-start">
            <div>
              <CardTitle>{loc(locale, path.title, path.titleAr)}</CardTitle>
              <CardDescription>
                {path.targetPositionId && `${tl.targetPosition}: ${loc(locale, positions.find((p) => p.id === path.targetPositionId)?.title, positions.find((p) => p.id === path.targetPositionId)?.titleAr)}`}
                {path.description && ` — ${path.description}`}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {ctx.employeeId && <ApiButton path={`learning/paths/${path.id}/enroll`} body={{ employeeId: ctx.employeeId, source: "self" }} label={tl.enrollPath} variant="secondary" />}
              {ctx.role !== "employee" && (
                <ApiFormDisclosure
                  trigger={tl.enrollFor}
                  variant="ghost"
                  path={`learning/paths/${path.id}/enroll`}
                  submitLabel={tl.enroll}
                  columns={1}
                  extra={{ source: "manager" }}
                  fields={[{ name: "employeeId", label: t.common.employee, type: "select", required: true, options: people.filter((x) => x.id !== ctx.employeeId).map((x) => ({ value: x.id, label: loc(locale, x.fullName, x.fullNameAr) })) }]}
                />
              )}
            </div>
          </CardHeader>
          <CardContent>
            <ol className="space-y-1 text-[12px]">
              {path.items.map((i) => (
                <li key={i.programId} className="text-fg">
                  <span className="font-mono text-fg-subtle">{formatNumber(locale, i.sequence)}.</span> {progName(i.programId)}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function EffectivenessTab({ db, ctx, t, locale }: P) {
  const programs = await learn.listPrograms(db, ctx);
  const [stats, results] = await Promise.all([learn.learningAnalytics(db, ctx), Promise.all(programs.map((p) => learn.programEffectiveness(db, ctx, p.id)))]);
  const tl = t.learning;
  const m = (x: { mean: number | null; n: number }, digits = 2, suffix = "") => (x.mean == null ? "—" : `${formatNumber(locale, x.mean, digits)}${suffix} (${fmt(tl.sample, { n: formatNumber(locale, x.n) })})`);
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>{tl.tabs.effectiveness}</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-[12px]" data-testid="effectiveness-table">
            <thead>
              <tr className="border-b border-bg-border text-[10px] uppercase tracking-[0.12em] text-fg-subtle">
                <th className="px-4 py-2 text-start font-semibold">{tl.tabs.catalog}</th>
                <th className="px-2 py-2 text-start font-semibold">{tl.completionRate}</th>
                <th className="px-2 py-2 text-start font-semibold">{tl.reaction}</th>
                <th className="px-2 py-2 text-start font-semibold">{tl.learningGain}</th>
                <th className="px-2 py-2 text-start font-semibold">{tl.behaviour}</th>
                <th className="px-4 py-2 text-start font-semibold">{tl.uplift}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.program.id} className="border-b border-bg-border last:border-0">
                  <td className="px-4 py-2 font-medium text-fg">{loc(locale, r.program.title, r.program.titleAr)}</td>
                  <td className="px-2 py-2 text-fg-muted">{r.completionRate != null ? `${formatNumber(locale, r.completionRate)}%` : "—"}</td>
                  <td className="px-2 py-2 text-fg-muted">{m(r.reaction, 1)}</td>
                  <td className="px-2 py-2 text-fg-muted">{m(r.learningGain, 0)}</td>
                  <td className="px-2 py-2 text-fg-muted">{m(r.behaviour, 1)}</td>
                  <td className="px-4 py-2 text-fg-muted">{m(r.competencyUplift, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{tl.byDepartment}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {stats.byDepartment.map((d) => (
              <div key={d.name}>
                <div className="flex justify-between text-[12px]">
                  <span className="text-fg">{loc(locale, d.name, d.nameAr)}</span>
                  <span className="font-mono text-fg-muted">{formatNumber(locale, d.participationRate)}%</span>
                </div>
                <Progress value={d.participationRate} className="mt-1" />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{tl.bySource}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {Object.entries(stats.bySource).map(([k, n]) => (
              <div key={k} className="flex justify-between text-[12px]">
                <span className="text-fg">{tl.source[k as keyof typeof tl.source]}</span>
                <span className="font-mono text-fg-muted">{formatNumber(locale, n)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
