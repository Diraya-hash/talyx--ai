import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { formatDate, formatNumber, loc } from "@/lib/i18n";
import { can, pageContext, tryRead } from "@/server/page";
import { visibleEmployeeIds } from "@/server/rbac";
import * as idpSvc from "@/server/services/idp";
import { getEmployee, listCompetencies, listEmployees } from "@/server/services/org";
import { listLearningPrograms } from "@/server/services/lna";
import { listEnrollments } from "@/server/services/learning";

const METHODS = ["stretch_assignment", "job_rotation", "on_the_job_project", "coaching", "mentoring", "peer_learning", "formal_learning", "certification"] as const;
const STATUSES = ["not_started", "in_progress", "completed", "blocked", "cancelled"] as const;

export default async function DevelopmentPage(props: { searchParams: Promise<{ employee?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const td = t.development;
  const employeeId = searchParams.employee ?? ctx.employeeId;
  const team = ctx.role !== "employee" ? await idpSvc.idpOverview(db, ctx, await visibleEmployeeIds(db, ctx)) : [];

  if (!employeeId) {
    return (
      <AppShell title={td.title} subtitle={td.subtitle}>
        <TeamPlans team={team} t={t} locale={locale} />
      </AppShell>
    );
  }
  const emp = await tryRead(() => getEmployee(db, ctx, employeeId));
  if (!emp) {
    return (
      <AppShell title={td.title} subtitle={td.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const plans = await idpSvc.listIdps(db, ctx, emp.id);
  const current = plans.find((p) => ["draft", "submitted", "active"].includes(p.status)) ?? plans[0];
  const [plan, proposals, competencies, programs, people, enrolled] = await Promise.all([
    current ? idpSvc.getIdp(db, ctx, current.id) : Promise.resolve(null),
    current && current.status !== "completed" && current.status !== "cancelled" ? idpSvc.proposeObjectives(db, ctx, current.id) : Promise.resolve([]),
    listCompetencies(db, ctx),
    listLearningPrograms(db, ctx),
    listEmployees(db, ctx),
    listEnrollments(db, ctx, emp.id),
  ]);
  const name = loc(locale, emp.fullName, emp.fullNameAr);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell title={td.title} subtitle={`${td.viewFor} ${name}`}>
      {!plan ? (
        <Card>
          <CardContent className="space-y-3">
            <EmptyState>{td.noPlan}</EmptyState>
            <ApiFormDisclosure
              trigger={td.create}
              variant="primary"
              path="idps"
              submitLabel={t.common.create}
              columns={1}
              extra={{ employeeId: emp.id, careerAspiration: emp.careerAspiration }}
              fields={[{ name: "title", label: td.planTitle, required: true, defaultValue: `${td.plan} ${new Date().getFullYear()}` }]}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2 space-y-6">
            <Card>
              <CardHeader className="items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{plan.idp.title}</CardTitle>
                    <StatusBadge status={plan.idp.status} label={t.enums.idpStatus[plan.idp.status]} />
                  </div>
                  <CardDescription>
                    <Link href={`/people/${emp.id}`} className="hover:text-fg">
                      {name}
                    </Link>
                    {plan.employee.careerAspiration && ` — ${plan.employee.careerAspiration}`}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2 justify-end">
                  {plan.permissions.canSubmit && <ApiButton path={`idps/${plan.idp.id}/submit`} label={td.submitPlan} />}
                  {plan.permissions.canApprove && <ApiButton path={`idps/${plan.idp.id}/approve`} label={td.approvePlan} />}
                  {plan.permissions.canApprove && (
                    <ApiFormDisclosure trigger={td.returnPlan} variant="ghost" path={`idps/${plan.idp.id}/return`} submitLabel={td.returnPlan} columns={1} fields={[{ name: "comment", label: t.common.note, type: "textarea", required: true }]} />
                  )}
                  {plan.permissions.canEvaluate && (
                    <ApiFormDisclosure
                      trigger={td.evaluate}
                      variant="secondary"
                      path={`idps/${plan.idp.id}/evaluate`}
                      submitLabel={t.common.save}
                      columns={1}
                      fields={[
                        { name: "effectivenessRating", label: td.effectiveness, type: "number", required: true, min: 1, max: 5, step: 1 },
                        { name: "effectivenessNote", label: td.effectivenessNote, type: "textarea", required: true },
                      ]}
                    />
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <Progress value={plan.progress} className="flex-1" />
                  <span className="font-mono text-[12px] text-fg">{formatNumber(locale, plan.progress)}%</span>
                </div>
                {plan.idp.effectivenessRating != null && (
                  <p className="mt-3 text-[12px] text-fg-muted">
                    {td.effectiveness}: <span className="font-mono text-fg">{formatNumber(locale, plan.idp.effectivenessRating)}</span> — {plan.idp.effectivenessNote}
                  </p>
                )}
              </CardContent>
            </Card>

            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-fg">{td.objectives}</h2>
              {plan.permissions.canEdit && (
                <ApiFormDisclosure
                  trigger={td.addObjective}
                  path={`idps/${plan.idp.id}/objectives`}
                  submitLabel={t.common.add}
                  fields={[
                    { name: "title", label: t.common.title, required: true, wide: true },
                    { name: "source", label: td.source, type: "select", required: true, defaultValue: "manual", options: (["manual", "career_aspiration", "performance", "competency_gap", "skill_gap"] as const).map((s) => ({ value: s, label: t.enums.idpSource[s] })) },
                    { name: "competencyId", label: t.review.competencies, type: "select", options: competencies.map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) })) },
                    { name: "currentLevel", label: td.from, type: "number", min: 1, max: 5, step: 1 },
                    { name: "targetLevel", label: td.to, type: "number", min: 1, max: 5, step: 1 },
                  ]}
                />
              )}
            </div>
            {plan.objectives.length === 0 && <EmptyState>{td.objectivesEmpty}</EmptyState>}
            {plan.objectives.map((o) => (
              <Card key={o.id} data-testid="idp-objective">
                <CardHeader className="items-start">
                  <div>
                    <CardTitle className="leading-snug">{o.title}</CardTitle>
                    <CardDescription>
                      {td.source}: {t.enums.idpSource[o.source]}
                      {o.competencyName && ` — ${loc(locale, o.competencyName, o.competencyNameAr)}`}
                      {o.currentLevel != null && o.targetLevel != null && ` (${formatNumber(locale, o.currentLevel)} → ${formatNumber(locale, o.targetLevel)})`}
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {o.actions.map((a) => (
                    <div key={a.id} className="rounded-lg border border-bg-border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-fg">{a.title}</span>
                        <StatusBadge status={a.status} label={t.enums.actionStatus[a.status]} />
                        <span className="text-[11px] text-fg-subtle">
                          {t.enums.method[a.method]} — {t.enums.bucket[a.bucket]}
                        </span>
                        {a.overdue && <StatusBadge status="high" label={td.overdue} />}
                      </div>
                      <p className="mt-1 text-[12px] text-fg-muted">{a.description}</p>
                      <dl className="mt-2 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                        <div>
                          <dt className="inline text-fg-subtle">{t.common.owner}: </dt>
                          <dd className="inline text-fg">{loc(locale, a.ownerName, a.ownerNameAr)}</dd>
                        </div>
                        <div>
                          <dt className="inline text-fg-subtle">{t.common.dueDate}: </dt>
                          <dd className="inline text-fg">
                            {formatDate(locale, a.startDate)} – {formatDate(locale, a.dueDate)}
                          </dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="inline text-fg-subtle">{td.successCriteria}: </dt>
                          <dd className="inline text-fg">{a.successCriteria}</dd>
                        </div>
                        {a.completionEvidence && (
                          <div className="sm:col-span-2">
                            <dt className="inline text-fg-subtle">{td.completionEvidence}: </dt>
                            <dd className="inline text-fg">{a.completionEvidence}</dd>
                          </div>
                        )}
                        {a.programTitle && (
                          <div className="sm:col-span-2 text-fg-subtle">{a.programTitle}</div>
                        )}
                      </dl>
                      <div className="mt-2 flex items-center gap-3">
                        <Progress value={a.status === "completed" ? 100 : a.progress} className="flex-1" />
                        <span className="font-mono text-[11px] text-fg-muted">{formatNumber(locale, a.status === "completed" ? 100 : a.progress)}%</span>
                      </div>
                      {(() => {
                        const enr = enrolled.find((x) => x.devActionId === a.id && x.status !== "withdrawn");
                        if (enr) return <p className="mt-2 text-[11px] text-fg-muted">{t.learning.linkedAction}: {t.learning.status[enr.status]} ({formatNumber(locale, enr.progress.percent)}%)</p>;
                        if (a.learningProgramId && (a.method === "formal_learning" || a.method === "certification") && a.status !== "completed" && a.status !== "cancelled")
                          return (
                            <div className="mt-2">
                              <ApiButton path="learning/enrollments" body={{ employeeId: emp.id, programId: a.learningProgramId, source: "idp", devActionId: a.id, dueDate: a.dueDate }} label={t.learning.enroll} variant="secondary" />
                            </div>
                          );
                        return null;
                      })()}
                      {plan.permissions.canEdit && a.status !== "completed" && a.status !== "cancelled" && (
                        <div className="mt-2">
                          <ApiFormDisclosure
                            trigger={td.updateAction}
                            variant="ghost"
                            method="PATCH"
                            path={`actions/${a.id}`}
                            submitLabel={t.common.save}
                            fields={[
                              { name: "status", label: t.common.status, type: "select", required: true, defaultValue: a.status, options: STATUSES.map((s) => ({ value: s, label: t.enums.actionStatus[s] })) },
                              { name: "progress", label: t.common.progress, type: "number", min: 0, max: 100, step: 5, defaultValue: a.progress },
                              { name: "completionEvidence", label: td.completionEvidence, type: "textarea" },
                            ]}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                  {plan.permissions.canEdit && (
                    <ApiFormDisclosure
                      trigger={td.addAction}
                      variant="ghost"
                      path={`idps/${plan.idp.id}/actions`}
                      submitLabel={t.common.add}
                      extra={{ objectiveId: o.id }}
                      fields={[
                        { name: "title", label: t.common.title, required: true },
                        { name: "method", label: td.method, type: "select", required: true, options: METHODS.map((m) => ({ value: m, label: `${t.enums.method[m]}` })) },
                        { name: "description", label: t.common.description, type: "textarea", required: true },
                        { name: "ownerEmployeeId", label: t.common.owner, type: "select", options: people.map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) })) },
                        { name: "learningProgramId", label: t.lna.program, type: "select", options: programs.map((p) => ({ value: p.id, label: loc(locale, p.title, p.titleAr) })) },
                        { name: "startDate", label: t.common.startDate, type: "date", required: true, defaultValue: today },
                        { name: "dueDate", label: t.common.dueDate, type: "date", required: true },
                        { name: "successCriteria", label: td.successCriteria, type: "textarea", required: true },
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
                <CardTitle>{td.mix}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(["experience", "exposure", "education"] as const).map((b) => (
                  <div key={b}>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-fg">{t.enums.bucket[b]}</span>
                      <span className="font-mono text-fg-muted">{formatNumber(locale, Math.round(plan.mix.mix[b] * 100))}%</span>
                    </div>
                    <Progress value={plan.mix.mix[b] * 100} className="mt-1" />
                  </div>
                ))}
                <p className="pt-1 text-[11px] text-fg-subtle">{plan.mix.balanced ? td.mixBalanced : plan.mix.notes.join(" ")}</p>
              </CardContent>
            </Card>

            {plan.permissions.canEdit && (
              <Card>
                <CardHeader>
                  <CardTitle>{td.proposals}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {proposals.length === 0 && <EmptyState>{td.proposalsEmpty}</EmptyState>}
                  {proposals.map((p, i) => {
                    const { reason, ...body } = p;
                    return (
                      <div key={i} className="rounded-lg border border-bg-border p-3">
                        <div className="text-[12px] font-medium text-fg">{p.title}</div>
                        <div className="mt-0.5 text-[11px] text-fg-muted">
                          {t.enums.idpSource[p.source]} — {reason}
                        </div>
                        <div className="mt-2">
                          <ApiButton path={`idps/${plan.idp.id}/objectives`} body={body} label={td.useProposal} variant="secondary" />
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>{td.milestones}</CardTitle>
                {plan.permissions.canEdit && (
                  <ApiFormDisclosure
                    trigger={td.addMilestone}
                    variant="ghost"
                    path={`idps/${plan.idp.id}/milestones`}
                    submitLabel={t.common.add}
                    columns={1}
                    fields={[
                      { name: "title", label: t.common.title, required: true },
                      { name: "dueDate", label: t.common.dueDate, type: "date", required: true },
                    ]}
                  />
                )}
              </CardHeader>
              <CardContent className="space-y-2">
                {plan.milestones.length === 0 && <EmptyState>{t.common.none}</EmptyState>}
                {plan.milestones.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-fg">
                      {m.title} <span className="text-fg-subtle">({formatDate(locale, m.dueDate)})</span>
                    </span>
                    {m.achievedAt ? (
                      <StatusBadge status="completed" label={td.achieved} />
                    ) : (
                      plan.permissions.canEdit && <ApiButton path={`milestones/${m.id}/achieve`} label={td.markAchieved} variant="ghost" />
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{td.feedback}</CardTitle>
                {plan.permissions.canGiveFeedback && (
                  <ApiFormDisclosure trigger={td.addFeedback} variant="ghost" path={`idps/${plan.idp.id}/feedback`} submitLabel={t.common.add} columns={1} fields={[{ name: "body", label: td.feedback, type: "textarea", required: true }]} />
                )}
              </CardHeader>
              <CardContent className="space-y-2">
                {plan.feedback.length === 0 && <EmptyState>{td.feedbackEmpty}</EmptyState>}
                {plan.feedback.map((f) => (
                  <div key={f.id} className="rounded-lg bg-bg-elevated/50 p-3 text-[12px]">
                    <p className="text-fg">{f.body}</p>
                    <div className="mt-1 text-[11px] text-fg-subtle">
                      {f.author}, {formatDate(locale, f.createdAt)}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {can(ctx, "idp.approve") && team.length > 0 && (
        <div className="mt-8">
          <TeamPlans team={team} t={t} locale={locale} />
        </div>
      )}
    </AppShell>
  );
}

function TeamPlans({ team, t, locale }: { team: Awaited<ReturnType<typeof idpSvc.idpOverview>>; t: import("@/lib/i18n").Dictionary; locale: "en" | "ar" }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.development.team}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {team.length === 0 && <EmptyState>{t.development.teamEmpty}</EmptyState>}
        {team.map((p) => (
          <Link key={p.id} href={`/development?employee=${p.employeeId}`} className="flex flex-wrap items-center gap-3 rounded-lg border border-bg-border px-3 py-2 hover:bg-bg-elevated/40">
            <span className="text-[13px] font-medium text-fg min-w-[10rem]">{loc(locale, p.fullName, p.fullNameAr)}</span>
            <StatusBadge status={p.status} label={t.enums.idpStatus[p.status]} />
            <span className="text-[11px] text-fg-muted">{p.title}</span>
            <span className="ms-auto font-mono text-[11px] text-fg-muted">{formatNumber(locale, p.progress)}%</span>
            {p.overdueCount > 0 && <StatusBadge status="high" label={`${formatNumber(locale, p.overdueCount)} ${t.development.overdue}`} />}
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
