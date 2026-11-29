import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { EmptyState, Stat, StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiFormDisclosure } from "@/components/workflow/api-form";
import { BOX_LABELS } from "@/domain/talent";
import { fmt, formatDate, formatNumber, loc, type Dictionary, type Locale } from "@/lib/i18n";
import { can, pageContext } from "@/server/page";
import type { Ctx } from "@/server/context";
import type { DB } from "@/db/client";
import * as talent from "@/server/services/talent";
import * as tint from "@/server/services/talent-intel";
import { listEmployees, listPositions } from "@/server/services/org";
import { cn } from "@/lib/utils";

const TABS = ["pools", "assess", "segmentation", "critical", "mobility", "pipeline"] as const;
type Tab = (typeof TABS)[number];
type P = { db: DB; ctx: Ctx; t: Dictionary; locale: Locale };

export default async function TalentPage(props: { searchParams: Promise<{ tab?: string }> }) {
  const searchParams = await props.searchParams;
  const { ctx, db, t, locale } = await pageContext();
  const tt = t.talent;
  if (!can(ctx, "talent.view")) {
    return (
      <AppShell title={tt.title} subtitle={tt.subtitle}>
        <EmptyState>{t.common.restrictedTitle}</EmptyState>
      </AppShell>
    );
  }
  const tabs = TABS.filter((k) => (k === "pipeline" ? can(ctx, "succession.view") : true));
  const tab: Tab = tabs.includes(searchParams.tab as Tab) ? (searchParams.tab as Tab) : "pools";
  const p = { db, ctx, t, locale };
  return (
    <AppShell title={tt.title} subtitle={tt.subtitle}>
      <nav className="mb-6 flex flex-wrap gap-2">
        {tabs.map((k) => (
          <Link
            key={k}
            href={`/talent?tab=${k}`}
            className={cn("rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors", k === tab ? "border-accent/40 bg-accent-subtle text-accent-fg" : "border-bg-border text-fg-muted hover:bg-bg-surface")}
          >
            {t.talentIntel.tabs[k]}
          </Link>
        ))}
      </nav>
      {tab === "pools" && <PoolsTab {...p} />}
      {tab === "assess" && <AssessTab {...p} />}
      {tab === "segmentation" && <SegmentationTab {...p} />}
      {tab === "critical" && <CriticalTab {...p} />}
      {tab === "mobility" && <MobilityTab {...p} />}
      {tab === "pipeline" && <PipelineTab {...p} />}
    </AppShell>
  );
}

async function PoolsTab({ db, ctx, t, locale }: P) {
  const tt = t.talent;
  const [pools, grid] = await Promise.all([talent.listPools(db, ctx), talent.talentGrid(db, ctx)]);
  const approvedFor = (boxes: number[]) => grid.placements.filter((p) => boxes.length === 0 || boxes.includes(p.box));
  return (
    <div className="space-y-6">
      {can(ctx, "pool.manage") && (
        <ApiFormDisclosure
          trigger={t.common.create}
          variant="primary"
          path="talent/pools"
          submitLabel={t.common.create}
          numberList={["eligibleBoxes"]}
          fields={[
            { name: "name", label: t.common.title, required: true },
            { name: "nameAr", label: t.admin.nameAr },
            { name: "eligibleBoxes", label: fmt(tt.eligible, { boxes: "1–9" }), required: true, hint: "8, 9" },
            { name: "description", label: t.common.description, type: "textarea" },
          ]}
        />
      )}
      {pools.length === 0 && <EmptyState>{tt.poolsEmpty}</EmptyState>}
      {pools.map((pool) => (
        <Card key={pool.id} className={cn(!pool.isActive && "opacity-60")}>
          <CardHeader>
            <div>
              <CardTitle>{loc(locale, pool.name, pool.nameAr)}</CardTitle>
              <CardDescription>
                {pool.description} — {fmt(tt.eligible, { boxes: pool.eligibleBoxes.map((b) => formatNumber(locale, b)).join(", ") })}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-fg-subtle">{fmt(tt.members, { count: formatNumber(locale, pool.approvedCount) })}</span>
              {can(ctx, "pool.manage") && (
                <ApiFormDisclosure
                  trigger={t.talentIntel.editPool}
                  variant="ghost"
                  method="PATCH"
                  path={`talent/pools/${pool.id}`}
                  submitLabel={t.common.save}
                  numberList={["eligibleBoxes"]}
                  fields={[
                    { name: "name", label: t.common.title, required: true, defaultValue: pool.name },
                    { name: "nameAr", label: t.admin.nameAr, defaultValue: pool.nameAr ?? "" },
                    { name: "eligibleBoxes", label: fmt(tt.eligible, { boxes: "1–9" }), required: true, defaultValue: pool.eligibleBoxes.join(", ") },
                    { name: "isActive", label: t.admin.active, type: "boolean", defaultValue: String(pool.isActive) },
                    { name: "description", label: t.common.description, type: "textarea", defaultValue: pool.description ?? "" },
                  ]}
                />
              )}
            </div>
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
                {can(ctx, "pool.manage") && m.status === "approved" && (
                  <ApiFormDisclosure trigger={t.common.remove} variant="ghost" path={`talent/pool-members/${m.id}/decide`} submitLabel={t.common.remove} columns={1} extra={{ decision: "removed" }} fields={[{ name: "note", label: t.common.reason, type: "textarea", required: true }]} />
                )}
              </div>
            ))}
            {can(ctx, "pool.nominate") && pool.isActive && (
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
  );
}

async function AssessTab({ db, ctx, t, locale }: P) {
  const tt = t.talent;
  const [grid, people] = await Promise.all([talent.talentGrid(db, ctx), listEmployees(db, ctx)]);
  const framework = grid.framework;
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>{tt.assess}</CardTitle>
            <CardDescription>
              {tt.assessHint} {t.talentIntel.evidenceHint}
            </CardDescription>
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
              nest={[
                { prefix: "c_", into: "criteriaRatings" },
                { prefix: "e_", into: "criteriaEvidence" },
              ]}
              fields={[
                { name: "employeeId", label: t.common.employee, type: "select", required: true, wide: true, options: people.filter((p) => p.id !== ctx.employeeId).map((p) => ({ value: p.id, label: loc(locale, p.fullName, p.fullNameAr) })) },
                ...framework.potentialCriteria.flatMap((c) => [
                  { name: `c_${c.key}`, label: `${loc(locale, c.label, c.labelAr)} (${formatNumber(locale, c.weight * 100)}%)`, type: "number" as const, required: true, min: 1, max: 5, step: 1 },
                  { name: `e_${c.key}`, label: fmt(t.talentIntel.evidence, { criterion: loc(locale, c.label, c.labelAr) }), required: true },
                ]),
                { name: "flightRisk", label: tt.flightRisk, type: "select", required: true, options: (["low", "medium", "high"] as const).map((r) => ({ value: r, label: t.enums.risk[r] })) },
                { name: "impactOfLoss", label: tt.impactOfLoss, type: "select", required: true, options: (["low", "medium", "high"] as const).map((r) => ({ value: r, label: t.enums.risk[r] })) },
                { name: "rationale", label: tt.rationale, type: "textarea", required: true },
              ]}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{tt.pending}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {grid.pending.length === 0 && <EmptyState>{tt.pendingEmpty}</EmptyState>}
          {grid.pending.map((a) => (
            <Link key={a.id} href={`/people/${a.employeeId}`} className="flex items-center justify-between gap-2 rounded-lg border border-bg-border px-3 py-2 text-[12px] hover:bg-bg-elevated/40">
              <span className="text-fg">{loc(locale, a.fullName, a.fullNameAr)}</span>
              <StatusBadge status="submitted" label={`${tt.box} ${formatNumber(locale, a.box)}`} />
            </Link>
          ))}
          <p className="pt-1 text-[11px] text-fg-subtle">{t.talentIntel.sessions}: /talent-review</p>
        </CardContent>
      </Card>
    </div>
  );
}

async function SegmentationTab({ db, ctx, t, locale }: P) {
  const ti = t.talentIntel;
  const seg = await tint.talentSegmentation(db, ctx);
  const keys = Object.keys(seg.segments) as (keyof typeof seg.segments)[];
  const max = Math.max(1, ...seg.boxes.map((b) => b.count));
  return (
    <div className="space-y-6">
      <p className="text-[12px] text-fg-muted">{fmt(ti.assessed, { n: formatNumber(locale, seg.assessed) })}</p>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3" data-testid="segments">
        {keys.map((k) => (
          <Stat key={k} label={ti.segments[k]} value={formatNumber(locale, seg.segments[k])} />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{ti.boxDistribution}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {seg.boxes.map((b) => (
              <div key={b.box} className="grid grid-cols-[150px_1fr_32px] items-center gap-2 text-[12px]">
                <span className="text-fg">
                  {formatNumber(locale, b.box)} {BOX_LABELS[b.box][locale]}
                </span>
                <Progress value={(b.count / max) * 100} />
                <span className="text-end font-mono text-fg-muted">{formatNumber(locale, b.count)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t.learning.byDepartment}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {seg.byDepartment.map((d) => (
              <div key={d.departmentId} className="rounded-lg border border-bg-border px-3 py-2 text-[12px]">
                <div className="font-medium text-fg">{loc(locale, d.name, d.nameAr)}</div>
                <div className="mt-1 flex flex-wrap gap-2 text-fg-muted">
                  {keys.filter((k) => d.counts[k] > 0).map((k) => (
                    <span key={k}>
                      {ti.segments[k]}: <span className="font-mono">{formatNumber(locale, d.counts[k])}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function CriticalTab({ db, ctx, t, locale }: P) {
  const ti = t.talentIntel;
  const list = await tint.criticalTalent(db, ctx);
  if (list.length === 0) return <EmptyState>{ti.criticalEmpty}</EmptyState>;
  return (
    <div className="space-y-3" data-testid="critical-talent">
      {list.map((c) => (
        <Card key={c.employeeId}>
          <CardContent className="flex flex-wrap items-center gap-3 text-[12px]">
            <Link href={`/people/${c.employeeId}`} className="min-w-[10rem] text-[13px] font-medium text-fg hover:text-accent">
              {loc(locale, c.fullName, c.fullNameAr)}
            </Link>
            <span className="text-fg-muted">{loc(locale, c.positionTitle, c.positionTitleAr)}</span>
            <StatusBadge status="info" label={`${t.talent.box} ${formatNumber(locale, c.box)}`} />
            {c.retentionRisk && <StatusBadge status={c.retentionRisk} label={`${ti.retentionRisk}: ${t.enums.risk[c.retentionRisk as "high" | "medium"]}`} />}
            <span className={cn("text-fg-muted", c.readyNowCover === 0 && "text-danger-fg")}>
              {ti.cover}: {formatNumber(locale, c.readyNowCover)}
            </span>
            {c.pools.length > 0 && <span className="text-fg-subtle">{c.pools.map((p) => loc(locale, p.name, p.nameAr)).join(", ")}</span>}
            {!c.hasDevelopmentPlan && <StatusBadge status="medium" label={ti.noPlan} />}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function MobilityTab({ db, ctx, t, locale }: P) {
  const ti = t.talentIntel;
  const [paths, positions, moves, stats, people] = await Promise.all([tint.listCareerPaths(db, ctx), listPositions(db, ctx), tint.listMoves(db, ctx), tint.mobilityAnalytics(db, ctx), listEmployees(db, ctx)]);
  const posName = (id: string | null) => loc(locale, positions.find((p) => p.id === id)?.title, positions.find((p) => p.id === id)?.titleAr) || "—";
  const posOpts = positions.map((p) => ({ value: p.id, label: loc(locale, p.title, p.titleAr) }));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={ti.movesLastYear} value={formatNumber(locale, stats.moves)} />
        <Stat label={ti.moveType.promotion} value={formatNumber(locale, stats.byType.promotion)} />
        <Stat label={ti.moveType.rotation} value={formatNumber(locale, stats.byType.rotation + stats.byType.lateral)} />
        <Stat label={ti.hitRate} value={stats.successionHitRate != null ? `${formatNumber(locale, stats.successionHitRate)}%` : "—"} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{ti.careerPaths}</CardTitle>
            {can(ctx, "pool.manage") && (
              <ApiFormDisclosure
                trigger={ti.addPath}
                path="career-paths"
                submitLabel={t.common.add}
                fields={[
                  { name: "fromPositionId", label: ti.fromPosition, type: "select", required: true, options: posOpts },
                  { name: "toPositionId", label: ti.toPosition, type: "select", required: true, options: posOpts },
                  { name: "typicalYears", label: ti.typicalYears, type: "number", min: 0, max: 30 },
                  { name: "notes", label: t.common.note },
                ]}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-2">
            {paths.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-bg-border px-3 py-2 text-[12px]">
                <span className="text-fg">{posName(p.fromPositionId)}</span>
                <span className="text-fg-subtle">{t.dir === "rtl" ? "←" : "→"}</span>
                <span className="font-medium text-fg">{posName(p.toPositionId)}</span>
                {p.typicalYears != null && <span className="text-fg-subtle">({formatNumber(locale, p.typicalYears)} {ti.typicalYears})</span>}
                {can(ctx, "pool.manage") && (
                  <span className="ms-auto">
                    <ApiButton path={`career-paths/${p.id}/delete`} label={ti.remove} variant="ghost" />
                  </span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{ti.moves}</CardTitle>
            {can(ctx, "talent.decide") && (
              <ApiFormDisclosure
                trigger={ti.recordMove}
                path="moves"
                submitLabel={t.common.save}
                fields={[
                  { name: "employeeId", label: t.common.employee, type: "select", required: true, options: people.filter((x) => x.id !== ctx.employeeId).map((x) => ({ value: x.id, label: loc(locale, x.fullName, x.fullNameAr) })) },
                  { name: "toPositionId", label: ti.toPosition, type: "select", required: true, options: posOpts },
                  { name: "moveType", label: t.common.status, type: "select", required: true, options: (["promotion", "lateral", "rotation", "demotion"] as const).map((m) => ({ value: m, label: ti.moveType[m] })) },
                  { name: "effectiveDate", label: ti.effectiveDate, type: "date", required: true },
                  { name: "notes", label: t.common.note, type: "textarea", required: true },
                ]}
              />
            )}
          </CardHeader>
          <CardContent className="space-y-2" data-testid="moves">
            {moves.map((m) => (
              <div key={m.id} className="rounded-lg border border-bg-border px-3 py-2 text-[12px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/people/${m.employeeId}`} className="font-medium text-fg hover:text-accent">
                    {loc(locale, m.fullName, m.fullNameAr)}
                  </Link>
                  <StatusBadge status={m.moveType === "promotion" ? "approved" : m.moveType === "demotion" ? "medium" : "in_progress"} label={ti.moveType[m.moveType]} />
                  {m.nominationId && <StatusBadge status="completed" label={ti.successionHit} />}
                  <span className="ms-auto text-fg-subtle">{formatDate(locale, m.effectiveDate)}</span>
                </div>
                <div className="mt-1 text-fg-muted">
                  {posName(m.fromPositionId)} {t.dir === "rtl" ? "←" : "→"} {posName(m.toPositionId)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

async function PipelineTab({ db, ctx, t, locale }: P) {
  const ti = t.talentIntel;
  const [pools, positions] = await Promise.all([tint.poolPipeline(db, ctx), tint.positionPipeline(db, ctx)]);
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{ti.poolRisk}</CardTitle>
            <CardDescription>{ti.poolRiskHint}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3" data-testid="pool-risk">
          {pools.map((p) => (
            <div key={p.pool.id}>
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-fg">{loc(locale, p.pool.name, p.pool.nameAr)}</span>
                <span className="font-mono text-fg">{formatNumber(locale, p.score)}</span>
              </div>
              <Progress value={p.score} className="mt-1" indicatorClassName={p.score >= 60 ? "bg-danger" : p.score >= 30 ? "bg-warning" : "bg-success"} />
              <div className="mt-1 text-[11px] text-fg-subtle">
                {fmt(t.talent.members, { count: formatNumber(locale, p.size) })} — {fmt(ti.unplaced, { n: formatNumber(locale, p.unplaced) })} — {fmt(ti.highFlight, { n: formatNumber(locale, p.highFlight) })}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{ti.positionPipeline}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {positions.map((p) => (
            <div key={p.positionId} className="rounded-lg border border-bg-border px-3 py-2 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-fg">{loc(locale, p.title, p.titleAr)}</span>
                <StatusBadge status={p.risk} label={t.enums.risk[p.risk]} />
              </div>
              <div className="mt-1 flex flex-wrap gap-3 text-fg-muted">
                {p.buckets.map((b) => (
                  <span key={b.code}>
                    {loc(locale, b.label, b.labelAr)}: <span className="font-mono text-fg">{formatNumber(locale, b.count)}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
