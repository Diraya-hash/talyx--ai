import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiForm, ApiFormDisclosure, type FieldSpec } from "@/components/workflow/api-form";
import { LinkButton, LinkForm } from "@/components/workflow/link-action";
import { fmt, formatDate, formatNumber, loc, type Dictionary, type Locale } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import type { Ctx } from "@/server/context";
import type { DB } from "@/db/client";
import * as cfg from "@/server/services/config";
import * as orgSvc from "@/server/services/org";
import * as usersSvc from "@/server/services/users";
import { listCycles } from "@/server/services/performance";
import { activeFramework } from "@/server/services/talent";
import { listReadinessLevels } from "@/server/services/succession";
import { cn } from "@/lib/utils";

const TABS = ["organization", "structure", "positions", "competencies", "performance", "talent", "succession", "users"] as const;
type Tab = (typeof TABS)[number];
const CATEGORY_TYPES = ["leadership", "strategic", "behavioral", "technical", "functional"] as const;

type P = { db: DB; ctx: Ctx; t: Dictionary; locale: Locale };

export default async function AdminPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const ta = t.admin;
  // Admin configures everything; HR configures performance and talent settings.
  const allowed = TABS.filter((tab) => (tab === "performance" ? can(ctx, "cycle.manage") : tab === "talent" ? can(ctx, "pool.manage") : can(ctx, "org.configure")));
  if (allowed.length === 0) {
    return (
      <AppShell title={ta.title} subtitle={ta.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const tab: Tab = allowed.includes(searchParams.tab as Tab) ? (searchParams.tab as Tab) : allowed[0];
  const p: P = { db, ctx, t, locale };

  return (
    <AppShell title={ta.title} subtitle={ta.subtitle}>
      <nav className="mb-6 flex flex-wrap gap-2" aria-label={ta.title}>
        {allowed.map((k) => (
          <Link
            key={k}
            href={`/admin?tab=${k}`}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors",
              k === tab ? "border-accent/40 bg-accent-subtle text-accent-fg" : "border-bg-border text-fg-muted hover:bg-bg-surface"
            )}
          >
            {ta.tabs[k]}
          </Link>
        ))}
      </nav>
      {tab === "organization" && <OrganizationTab {...p} />}
      {tab === "structure" && <StructureTab {...p} />}
      {tab === "positions" && <PositionsTab {...p} />}
      {tab === "competencies" && <CompetenciesTab {...p} />}
      {tab === "performance" && <PerformanceTab {...p} />}
      {tab === "talent" && <TalentTab {...p} />}
      {tab === "succession" && <SuccessionTab {...p} />}
      {tab === "users" && <UsersTab {...p} />}
    </AppShell>
  );
}

function Section({ title, description, action, children }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="mb-6">
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="space-y-2">{children}</CardContent>
    </Card>
  );
}

function Row({ children, inactive }: { children: React.ReactNode; inactive?: boolean }) {
  return <div className={cn("flex flex-wrap items-center gap-3 rounded-lg border border-bg-border px-3 py-2 text-[12px]", inactive && "opacity-60")}>{children}</div>;
}

const NONE = "__null";

// ---------- Organization ----------

async function OrganizationTab({ db, ctx, t, locale }: P) {
  const [org, depts] = await Promise.all([usersSvc.getOrganization(db, ctx), orgSvc.listDepartments(db, ctx)]);
  const ta = t.admin;
  const deptOptions = (exceptId?: string) => [{ value: NONE, label: ta.noParent }, ...depts.filter((d) => d.id !== exceptId).map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) }))];
  return (
    <>
      <Section title={ta.tabs.organization}>
        <ApiForm
          method="PATCH"
          path="organization"
          submitLabel={t.common.save}
          fields={[
            { name: "name", label: ta.orgName, required: true, defaultValue: org.name },
            { name: "defaultLocale", label: ta.defaultLanguage, type: "select", required: true, defaultValue: org.defaultLocale, options: [{ value: "en", label: "English" }, { value: "ar", label: "العربية" }] },
          ]}
        />
      </Section>
      <Section
        title={ta.departments}
        action={
          <ApiFormDisclosure
            trigger={t.common.add}
            path="departments"
            submitLabel={t.common.create}
            fields={[
              { name: "name", label: ta.nameEn, required: true },
              { name: "nameAr", label: ta.nameAr },
              { name: "parentId", label: ta.parent, type: "select", options: depts.map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) })) },
            ]}
          />
        }
      >
        {depts.map((d) => (
          <Row key={d.id}>
            <span className="min-w-[10rem] font-medium text-fg">{loc(locale, d.name, d.nameAr)}</span>
            <span className="flex-1 text-fg-subtle">{ta.parent}: {loc(locale, depts.find((x) => x.id === d.parentId)?.name, depts.find((x) => x.id === d.parentId)?.nameAr) || ta.noParent}</span>
            <ApiFormDisclosure
              trigger={ta.edit}
              variant="ghost"
              method="PATCH"
              path={`departments/${d.id}`}
              submitLabel={t.common.save}
              fields={[
                { name: "name", label: ta.nameEn, required: true, defaultValue: d.name },
                { name: "nameAr", label: ta.nameAr, defaultValue: d.nameAr ?? "" },
                { name: "parentId", label: ta.parent, type: "select", required: true, defaultValue: d.parentId ?? NONE, options: deptOptions(d.id) },
              ]}
            />
          </Row>
        ))}
      </Section>
    </>
  );
}

// ---------- Structure: employees ----------

async function StructureTab({ db, ctx, t, locale }: P) {
  const [people, depts, positions] = await Promise.all([orgSvc.listEmployees(db, ctx), orgSvc.listDepartments(db, ctx), cfg.listAllPositions(db, ctx)]);
  const ta = t.admin;
  const deptOpts = depts.map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) }));
  const posOpts = positions.filter((x) => x.isActive).map((x) => ({ value: x.id, label: loc(locale, x.title, x.titleAr) }));
  const personOpts = (except?: string) => people.filter((x) => x.id !== except).map((x) => ({ value: x.id, label: loc(locale, x.fullName, x.fullNameAr) }));
  const fields = (e?: (typeof people)[number]): FieldSpec[] => [
    ...(e ? [] : [{ name: "employeeNo", label: ta.employeeNo, required: true }]),
    { name: "fullName", label: ta.fullName, required: true, defaultValue: e?.fullName },
    { name: "fullNameAr", label: ta.fullNameAr, defaultValue: e?.fullNameAr ?? "" },
    { name: "email", label: ta.email, type: "email", required: true, defaultValue: e?.email },
    { name: "departmentId", label: t.common.department, type: "select", defaultValue: e?.departmentId ?? "", options: deptOpts },
    { name: "positionId", label: t.common.position, type: "select", defaultValue: e?.positionId ?? "", options: posOpts },
    { name: "managerId", label: t.common.manager, type: "select", required: !!e, defaultValue: e ? (e.managerId ?? NONE) : "", options: [...(e ? [{ value: NONE, label: t.common.none }] : []), ...personOpts(e?.id)] },
    { name: "hireDate", label: t.people.hireDate, type: "date", defaultValue: e?.hireDate ?? "" },
    ...(e
      ? [{ name: "status", label: ta.status, type: "select" as const, required: true, defaultValue: e.status, options: (["active", "on_leave", "terminated"] as const).map((v) => ({ value: v, label: ta.employeeStatus[v] })) }]
      : []),
  ];
  return (
    <Section title={ta.employees} action={<ApiFormDisclosure trigger={ta.addEmployee} variant="primary" path="employees" submitLabel={t.common.create} fields={fields()} />}>
      {people.map((e) => (
        <Row key={e.id} inactive={e.status === "terminated"}>
          <span className="font-mono text-fg-subtle">{e.employeeNo}</span>
          <Link href={`/people/${e.id}`} className="min-w-[10rem] font-medium text-fg hover:text-accent">
            {loc(locale, e.fullName, e.fullNameAr)}
          </Link>
          <span className="flex-1 text-fg-muted">
            {loc(locale, e.positionTitle, e.positionTitleAr)} — {loc(locale, e.departmentName, e.departmentNameAr)}
          </span>
          <StatusBadge status={e.status === "active" ? "active" : e.status === "on_leave" ? "medium" : "cancelled"} label={ta.employeeStatus[e.status]} />
          <ApiFormDisclosure trigger={ta.edit} variant="ghost" method="PATCH" path={`employees/${e.id}`} submitLabel={t.common.save} fields={fields(e)} />
        </Row>
      ))}
    </Section>
  );
}

// ---------- Positions ----------

async function PositionsTab({ db, ctx, t, locale }: P) {
  const [positions, depts, comps, reqs] = await Promise.all([cfg.listAllPositions(db, ctx), orgSvc.listDepartments(db, ctx), orgSvc.listCompetencies(db, ctx), cfg.listPositionRequirements(db, ctx)]);
  const ta = t.admin;
  const deptOpts = depts.map((d) => ({ value: d.id, label: loc(locale, d.name, d.nameAr) }));
  const fields = (x?: (typeof positions)[number]): FieldSpec[] => [
    { name: "title", label: t.common.title, required: true, defaultValue: x?.title },
    { name: "titleAr", label: ta.titleAr, defaultValue: x?.titleAr ?? "" },
    { name: "grade", label: ta.grade, defaultValue: x?.grade ?? "" },
    { name: "departmentId", label: t.common.department, type: "select", defaultValue: x?.departmentId ?? "", options: deptOpts },
    {
      name: "reportsToPositionId",
      label: ta.reportsTo,
      type: "select",
      required: !!x,
      defaultValue: x ? (x.reportsToPositionId ?? NONE) : "",
      options: [...(x ? [{ value: NONE, label: t.common.none }] : []), ...positions.filter((o) => o.id !== x?.id).map((o) => ({ value: o.id, label: loc(locale, o.title, o.titleAr) }))],
    },
    ...(x ? [{ name: "isActive", label: ta.active, type: "boolean" as const, defaultValue: String(x.isActive) }] : []),
  ];
  return (
    <Section title={ta.tabs.positions} description={ta.requirementsHint} action={<ApiFormDisclosure trigger={t.common.add} variant="primary" path="positions" submitLabel={t.common.create} fields={fields()} />}>
      {positions.map((x) => {
        const mine = reqs.filter((r) => r.positionId === x.id);
        return (
          <div key={x.id} className={cn("rounded-lg border border-bg-border p-3", !x.isActive && "opacity-60")} data-testid="admin-position">
            <div className="flex flex-wrap items-center gap-3 text-[12px]">
              <span className="font-medium text-fg">{loc(locale, x.title, x.titleAr)}</span>
              {x.grade && <span className="font-mono text-fg-subtle">{x.grade}</span>}
              {!x.isActive && <StatusBadge status="cancelled" label={ta.inactive} />}
              <span className="flex-1 text-fg-subtle">
                {mine.map((r) => `${loc(locale, comps.find((c) => c.id === r.competencyId)?.name, comps.find((c) => c.id === r.competencyId)?.nameAr)} ${formatNumber(locale, r.requiredLevel)}`).join(t.dir === "rtl" ? "، " : ", ")}
              </span>
              <ApiFormDisclosure trigger={ta.edit} variant="ghost" method="PATCH" path={`positions/${x.id}`} submitLabel={t.common.save} fields={fields(x)} />
              <ApiFormDisclosure
                trigger={ta.requirements}
                variant="ghost"
                path={`positions/${x.id}/requirements`}
                submitLabel={t.common.save}
                rows={[{ prefix: "r_", into: "requirements", requiredKey: "requiredLevel" }]}
                extra={Object.fromEntries(comps.map((c, i) => [`r_${i}_competencyId`, c.id]))}
                fields={comps.map((c, i) => ({
                  name: `r_${i}_requiredLevel`,
                  label: loc(locale, c.name, c.nameAr),
                  type: "number" as const,
                  min: 1,
                  max: 5,
                  step: 1,
                  defaultValue: mine.find((r) => r.competencyId === c.id)?.requiredLevel ?? "",
                }))}
              />
            </div>
          </div>
        );
      })}
    </Section>
  );
}

// ---------- Competencies ----------

async function CompetenciesTab({ db, ctx, t, locale }: P) {
  const [cats, levels, comps] = await Promise.all([cfg.listCategories(db, ctx), cfg.listProficiencyLevels(db, ctx), orgSvc.listAllCompetencies(db, ctx)]);
  const ta = t.admin;
  const typeOpts = CATEGORY_TYPES.map((v) => ({ value: v, label: t.enums.category[v] }));
  const catOpts = cats.filter((c) => c.isActive).map((c) => ({ value: c.id, label: loc(locale, c.name, c.nameAr) }));
  const compFields = (c?: (typeof comps)[number]): FieldSpec[] => [
    ...(c ? [] : [{ name: "code", label: ta.code, required: true, hint: "LEAD-PEOPLE" }]),
    { name: "name", label: ta.nameEn, required: true, defaultValue: c?.name },
    { name: "nameAr", label: ta.nameAr, defaultValue: c?.nameAr ?? "" },
    { name: "categoryId", label: ta.category, type: "select", required: true, defaultValue: c?.categoryId ?? undefined, options: catOpts },
    { name: "kind", label: ta.kind, type: "select", required: true, defaultValue: c?.kind ?? "competency", options: (["competency", "skill"] as const).map((k) => ({ value: k, label: ta.kinds[k] })) },
    ...(c ? [{ name: "isActive", label: ta.active, type: "boolean" as const, defaultValue: String(c.isActive) }] : []),
    { name: "description", label: t.common.description, type: "textarea", defaultValue: c?.description ?? "" },
  ];
  return (
    <>
      <Section
        title={ta.categories}
        description={ta.categoryTypeHint}
        action={
          <ApiFormDisclosure
            trigger={t.common.add}
            path="config/categories"
            submitLabel={t.common.create}
            fields={[
              { name: "code", label: ta.code, required: true, hint: "digital" },
              { name: "type", label: ta.categoryType, type: "select", required: true, options: typeOpts },
              { name: "name", label: ta.nameEn, required: true },
              { name: "nameAr", label: ta.nameAr },
              { name: "sortOrder", label: ta.sortOrder, type: "number", min: 0, step: 1, defaultValue: cats.length },
            ]}
          />
        }
      >
        {cats.map((c) => (
          <Row key={c.id} inactive={!c.isActive}>
            <span className="font-mono text-fg-subtle">{c.code}</span>
            <span className="min-w-[10rem] font-medium text-fg">{loc(locale, c.name, c.nameAr)}</span>
            <span className="flex-1 text-fg-muted">{ta.categoryType}: {t.enums.category[c.type]}</span>
            <ApiFormDisclosure
              trigger={ta.edit}
              variant="ghost"
              method="PATCH"
              path={`config/categories/${c.id}`}
              submitLabel={t.common.save}
              fields={[
                { name: "name", label: ta.nameEn, required: true, defaultValue: c.name },
                { name: "nameAr", label: ta.nameAr, defaultValue: c.nameAr ?? "" },
                { name: "type", label: ta.categoryType, type: "select", required: true, defaultValue: c.type, options: typeOpts },
                { name: "sortOrder", label: ta.sortOrder, type: "number", step: 1, defaultValue: c.sortOrder },
                { name: "isActive", label: ta.active, type: "boolean", defaultValue: String(c.isActive) },
              ]}
            />
          </Row>
        ))}
      </Section>

      <Section title={ta.proficiency} description={ta.proficiencyHint}>
        <ApiForm
          path="config/proficiency-levels"
          submitLabel={t.common.save}
          rows={[{ prefix: "l_", into: "levels" }]}
          extra={Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`l_${n}_level`, n]))}
          fields={[1, 2, 3, 4, 5].flatMap((n) => {
            const l = levels.find((x) => x.level === n);
            return [
              { name: `l_${n}_label`, label: `${n} — ${ta.nameEn}`, required: true, defaultValue: l?.label ?? "" },
              { name: `l_${n}_labelAr`, label: `${n} — ${ta.nameAr}`, defaultValue: l?.labelAr ?? "" },
            ];
          })}
        />
      </Section>

      <Section title={ta.competencies} action={<ApiFormDisclosure trigger={t.common.add} variant="primary" path="competencies" submitLabel={t.common.create} fields={compFields()} />}>
        {comps.map((c) => (
          <Row key={c.id} inactive={!c.isActive}>
            <span className="font-mono text-fg-subtle">{c.code}</span>
            <span className="min-w-[10rem] font-medium text-fg">{loc(locale, c.name, c.nameAr)}</span>
            <span className="flex-1 text-fg-muted">
              {loc(locale, cats.find((x) => x.id === c.categoryId)?.name, cats.find((x) => x.id === c.categoryId)?.nameAr)} — {ta.kinds[c.kind]}
            </span>
            <ApiFormDisclosure trigger={ta.edit} variant="ghost" method="PATCH" path={`competencies/${c.id}`} submitLabel={t.common.save} fields={compFields(c)} />
          </Row>
        ))}
      </Section>
    </>
  );
}

// ---------- Performance: rating scales and cycles ----------

async function PerformanceTab({ db, ctx, t, locale }: P) {
  const [scales, cycles] = await Promise.all([cfg.listRatingScales(db, ctx), listCycles(db, ctx)]);
  const ta = t.admin;
  const pointFields = (count: number, pts?: { label: string; labelAr?: string }[]): FieldSpec[] =>
    Array.from({ length: count }, (_, i) => [
      { name: `p_${i}_label`, label: fmt(ta.point, { n: i + 1 }), required: i < 3, defaultValue: pts?.[i]?.label ?? "" },
      { name: `p_${i}_labelAr`, label: `${fmt(ta.point, { n: i + 1 })} (AR)`, defaultValue: pts?.[i]?.labelAr ?? "" },
    ]).flat();
  const pointValues = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`p_${i}_value`, i + 1]));
  return (
    <>
      <Section
        title={ta.ratingScales}
        description={ta.ratingScalesHint}
        action={
          <ApiFormDisclosure
            trigger={ta.addScale}
            path="config/rating-scales"
            submitLabel={t.common.create}
            rows={[{ prefix: "p_", into: "points", requiredKey: "label" }]}
            extra={pointValues(7)}
            fields={[{ name: "name", label: ta.nameEn, required: true }, { name: "nameAr", label: ta.nameAr }, ...pointFields(7)]}
          />
        }
      >
        {scales.map((s) => (
          <Row key={s.id} inactive={!s.isActive}>
            <span className="min-w-[10rem] font-medium text-fg">{loc(locale, s.name, s.nameAr)}</span>
            <span className="flex-1 text-fg-muted">{s.points.map((p) => `${formatNumber(locale, p.value)} ${loc(locale, p.label, p.labelAr)}`).join(t.dir === "rtl" ? "، " : ", ")}</span>
            <ApiFormDisclosure
              trigger={ta.edit}
              variant="ghost"
              method="PATCH"
              path={`config/rating-scales/${s.id}`}
              submitLabel={t.common.save}
              rows={[{ prefix: "p_", into: "points", requiredKey: "label" }]}
              extra={pointValues(s.points.length)}
              fields={[{ name: "name", label: ta.nameEn, required: true, defaultValue: s.name }, { name: "nameAr", label: ta.nameAr, defaultValue: s.nameAr ?? "" }, ...pointFields(s.points.length, s.points)]}
            />
          </Row>
        ))}
      </Section>
      <Section title={ta.cycles} description={ta.cycleLocked}>
        {cycles.map((c) => {
          const editable = c.status === "draft" || c.status === "goal_setting";
          return (
            <Row key={c.id}>
              <span className="min-w-[10rem] font-medium text-fg">{c.name}</span>
              <StatusBadge status={c.status} label={t.enums.cycleStatus[c.status]} />
              <span className="flex-1 text-fg-muted">
                {formatDate(locale, c.periodStart)} – {formatDate(locale, c.periodEnd)} — {ta.scale}: {loc(locale, scales.find((s) => s.id === c.ratingScaleId)?.name, scales.find((s) => s.id === c.ratingScaleId)?.nameAr) || `1–${c.ratingScaleMax}`}
              </span>
              {editable && (
                <ApiFormDisclosure
                  trigger={ta.edit}
                  variant="ghost"
                  method="PATCH"
                  path={`cycles/${c.id}`}
                  submitLabel={t.common.save}
                  fields={[
                    { name: "name", label: t.performance.cycleName, required: true, defaultValue: c.name },
                    { name: "periodStart", label: t.performance.periodStart, type: "date", required: true, defaultValue: c.periodStart },
                    { name: "periodEnd", label: t.performance.periodEnd, type: "date", required: true, defaultValue: c.periodEnd },
                    { name: "goalsWeight", label: t.performance.goalsWeight, type: "number", min: 0, max: 1, step: 0.05, defaultValue: c.goalsWeight },
                    ...(c.status === "draft"
                      ? [{ name: "ratingScaleId", label: ta.scale, type: "select" as const, defaultValue: c.ratingScaleId ?? "", options: scales.filter((s) => s.isActive).map((s) => ({ value: s.id, label: loc(locale, s.name, s.nameAr) })) }]
                      : []),
                  ]}
                />
              )}
            </Row>
          );
        })}
      </Section>
    </>
  );
}

// ---------- Talent: 9-box framework ----------

async function TalentTab({ db, ctx, t, locale }: P) {
  const [current, versions] = await Promise.all([activeFramework(db, ctx), cfg.listFrameworks(db, ctx)]);
  const ta = t.admin;
  const criteria = current?.potentialCriteria ?? [];
  const slots = Math.max(criteria.length + 2, 4);
  return (
    <>
      <Section title={ta.framework} description={ta.frameworkHint}>
        <ApiForm
          path="talent/frameworks"
          submitLabel={ta.publish}
          rows={[{ prefix: "c_", into: "potentialCriteria", requiredKey: "key" }]}
          fields={[
            { name: "name", label: t.common.title, required: true, defaultValue: current ? `${current.name} (rev)` : "", wide: true },
            { name: "performanceMediumMin", label: `${t.talent.performance} — ${t.enums.priority.medium} ≥`, type: "number", required: true, step: 0.1, defaultValue: current?.performanceMediumMin },
            { name: "performanceHighMin", label: `${t.talent.performance} — ${t.enums.priority.high} ≥`, type: "number", required: true, step: 0.1, defaultValue: current?.performanceHighMin },
            { name: "potentialMediumMin", label: `${t.talent.potential} — ${t.enums.priority.medium} ≥`, type: "number", required: true, step: 0.1, defaultValue: current?.potentialMediumMin },
            { name: "potentialHighMin", label: `${t.talent.potential} — ${t.enums.priority.high} ≥`, type: "number", required: true, step: 0.1, defaultValue: current?.potentialHighMin },
            ...Array.from({ length: slots }, (_, i) => [
              { name: `c_${i}_key`, label: `${ta.criterionKey} ${i + 1}`, defaultValue: criteria[i]?.key ?? "", hint: i === 0 ? "learning_agility" : undefined },
              { name: `c_${i}_weight`, label: `${t.talent.weight} ${i + 1} (0–1)`, type: "number" as const, step: 0.05, min: 0, max: 1, defaultValue: criteria[i]?.weight ?? "" },
              { name: `c_${i}_label`, label: `${ta.nameEn} ${i + 1}`, defaultValue: criteria[i]?.label ?? "" },
              { name: `c_${i}_labelAr`, label: `${ta.nameAr} ${i + 1}`, defaultValue: criteria[i]?.labelAr ?? "" },
            ]).flat(),
          ]}
        />
      </Section>
      <Section title={ta.versions}>
        {versions.map((v) => (
          <Row key={v.id} inactive={!v.isActive}>
            <span className="min-w-[10rem] font-medium text-fg">{v.name}</span>
            {v.isActive && <StatusBadge status="active" label={ta.active} />}
            <span className="flex-1 text-fg-muted">{v.potentialCriteria.map((c) => `${loc(locale, c.label, c.labelAr)} ${formatNumber(locale, c.weight * 100)}%`).join(t.dir === "rtl" ? "، " : ", ")}</span>
            <span className="text-fg-subtle">{formatDate(locale, v.createdAt)}</span>
          </Row>
        ))}
      </Section>
    </>
  );
}

// ---------- Succession: readiness levels ----------

async function SuccessionTab({ db, ctx, t, locale }: P) {
  const levels = await listReadinessLevels(db, ctx);
  const ta = t.admin;
  const slots = levels.length + 2;
  return (
    <Section title={ta.readiness} description={ta.readinessHint}>
      <div className="mb-3 flex flex-wrap gap-2">
        {levels.map((l) => (
          <StatusBadge key={l.id} status={l.countsAsReadyNow ? "approved" : l.countsAsCoverage ? "in_progress" : "draft"} label={loc(locale, l.label, l.labelAr)} />
        ))}
      </div>
      <ApiForm
        path="succession/readiness-levels"
        submitLabel={t.common.save}
        rows={[{ prefix: "rl_", into: "levels", requiredKey: "code" }]}
        fields={Array.from({ length: slots }, (_, i) => [
          { name: `rl_${i}_code`, label: `${ta.code} ${i + 1}`, defaultValue: levels[i]?.code ?? "" },
          { name: `rl_${i}_label`, label: `${ta.nameEn} ${i + 1}`, defaultValue: levels[i]?.label ?? "" },
          { name: `rl_${i}_labelAr`, label: `${ta.nameAr} ${i + 1}`, defaultValue: levels[i]?.labelAr ?? "" },
          { name: `rl_${i}_countsAsReadyNow`, label: ta.countsReadyNow, type: "boolean" as const, defaultValue: String(levels[i]?.countsAsReadyNow ?? false) },
          { name: `rl_${i}_countsAsCoverage`, label: ta.countsCoverage, type: "boolean" as const, defaultValue: String(levels[i]?.countsAsCoverage ?? true) },
        ]).flat()}
      />
    </Section>
  );
}

// ---------- Users & roles ----------

async function UsersTab({ db, ctx, t, locale }: P) {
  const [list, people] = await Promise.all([usersSvc.listUsers(db, ctx), orgSvc.listEmployees(db, ctx)]);
  const ta = t.admin;
  const roleOpts = (["admin", "hrbp", "manager", "employee"] as const).map((r) => ({ value: r, label: t.roles[r] }));
  const linked = new Set(list.map((u) => u.employeeId).filter(Boolean));
  const empOpts = (current?: string | null) =>
    people.filter((e) => !linked.has(e.id) || e.id === current).map((e) => ({ value: e.id, label: loc(locale, e.fullName, e.fullNameAr) }));
  return (
    <Section
      title={ta.users}
      description={ta.ssoNote}
      action={
        <LinkForm
          trigger={ta.invite}
          path="users/invite"
          submitLabel={ta.invite}
          fields={[
            { name: "email", label: ta.email, type: "email", required: true },
            { name: "displayName", label: t.account.displayName, required: true },
            { name: "role", label: ta.role, type: "select", required: true, defaultValue: "employee", options: roleOpts },
            { name: "employeeId", label: ta.linkedEmployee, type: "select", options: empOpts() },
          ]}
        />
      }
    >
      {list.map((u) => (
        <div key={u.userId} className={cn("rounded-lg border border-bg-border p-3 text-[12px]", !u.isActive && "opacity-60")} data-testid="admin-user">
          <div className="flex flex-wrap items-center gap-3">
            <span className="min-w-[10rem] font-medium text-fg">{u.displayName}</span>
            <span className="text-fg-muted" dir="ltr">{u.email}</span>
            <StatusBadge status="active" label={t.roles[u.role]} />
            {!u.isActive && <StatusBadge status="cancelled" label={ta.inactive} />}
            {u.invitePending && <StatusBadge status="submitted" label={ta.invitePending} />}
            <span className="flex-1 text-fg-subtle">
              {loc(locale, u.employeeName, u.employeeNameAr)}
              {u.lastSeenAt && ` — ${ta.lastSeen}: ${formatDate(locale, u.lastSeenAt)}`} — {ta.sessions}: {formatNumber(locale, u.activeSessions)}
            </span>
          </div>
          {u.userId !== ctx.userId && (
            <div className="mt-2 flex flex-wrap items-start gap-2">
              <ApiFormDisclosure
                trigger={ta.edit}
                variant="ghost"
                method="PATCH"
                path={`users/${u.userId}`}
                submitLabel={t.common.save}
                fields={[
                  { name: "displayName", label: t.account.displayName, required: true, defaultValue: u.displayName },
                  { name: "role", label: ta.role, type: "select", required: true, defaultValue: u.role, options: roleOpts },
                  { name: "employeeId", label: ta.linkedEmployee, type: "select", required: true, defaultValue: u.employeeId ?? NONE, options: [{ value: NONE, label: t.common.none }, ...empOpts(u.employeeId)] },
                ]}
              />
              {u.invitePending ? <LinkButton path={`users/${u.userId}/resend-invite`} label={ta.resendInvite} /> : u.isActive && <LinkButton path={`users/${u.userId}/reset-link`} label={ta.resetLink} />}
              {u.activeSessions > 0 && <ApiButton path={`users/${u.userId}/revoke-sessions`} label={ta.revokeSessions} variant="ghost" />}
              <ApiFormDisclosure
                trigger={u.isActive ? ta.deactivate : ta.activate}
                variant="ghost"
                path={`users/${u.userId}/active`}
                submitLabel={u.isActive ? ta.deactivate : ta.activate}
                columns={1}
                extra={{ active: !u.isActive }}
                fields={[{ name: "reason", label: t.common.reason, type: "textarea", required: true }]}
              />
            </div>
          )}
        </div>
      ))}
    </Section>
  );
}
