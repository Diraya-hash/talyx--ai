"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  Sparkles,
  Check,
  RotateCcw,
  ChevronLeft,
  SlidersHorizontal,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  competencyLibrary,
  proficiencyLabels,
  calculateGap,
  gapPriority,
  type Proficiency,
  type Competency,
} from "@/lib/mock-data";
import { recommend } from "@/lib/lna";
import { cn } from "@/lib/utils";

const ROLES = [
  "Senior Specialist, L&D",
  "L&D Manager",
  "HR Business Partner",
  "Capability Lead",
  "Talent Development Director",
];

const CATEGORIES: Competency["category"][] = [
  "Leadership",
  "Technical",
  "Behavioral",
  "Strategic",
];

const categoryBadge: Record<Competency["category"], "info" | "accent" | "success" | "warning"> = {
  Leadership: "info",
  Technical: "accent",
  Behavioral: "success",
  Strategic: "warning",
};

export default function LNAPage() {
  const [step, setStep] = useState<"build" | "assess" | "results">("build");
  const [role, setRole] = useState(ROLES[0]);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(competencyLibrary.map((c) => c.id))
  );
  const [ratings, setRatings] = useState<Record<string, Proficiency>>({});

  const activeCompetencies = useMemo(
    () => competencyLibrary.filter((c) => selected.has(c.id)),
    [selected]
  );

  const completedCount = activeCompetencies.filter((c) => ratings[c.id]).length;
  const totalCount = activeCompetencies.length;
  const completionPct = totalCount ? (completedCount / totalCount) * 100 : 0;

  const results = useMemo(() => {
    return activeCompetencies
      .map((c) => {
        const current = ratings[c.id] ?? 1;
        const gap = calculateGap(current, c.targetLevel);
        return { ...c, currentLevel: current, gap, priority: gapPriority(gap) };
      })
      .sort((a, b) => b.gap - a.gap);
  }, [ratings, activeCompetencies]);

  const recommendations = useMemo(
    () => results.filter((r) => r.gap > 0).slice(0, 4).map(recommend),
    [results]
  );

  function toggleCompetency(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleRate(id: string, level: Proficiency) {
    setRatings((prev) => ({ ...prev, [id]: level }));
  }

  function handleReset() {
    setRatings({});
    setSelected(new Set(competencyLibrary.map((c) => c.id)));
    setStep("build");
  }

  return (
    <AppShell
      title="Learning Needs Analysis"
      subtitle="Capability assessment"
      breadcrumb="LNA"
    >
      {/* Stepper */}
      <div className="mb-8 flex items-center gap-3">
        {[
          { id: "build", label: "Build" },
          { id: "assess", label: "Assess" },
          { id: "results", label: "Results" },
        ].map((s, i, arr) => {
          const active = step === s.id;
          const order = ["build", "assess", "results"];
          const done = order.indexOf(step) > order.indexOf(s.id);
          return (
            <div key={s.id} className="flex items-center gap-3">
              <div
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold transition-all",
                  active && "bg-accent text-white border-accent shadow-glow",
                  done && "bg-success-subtle text-success-fg border-success/30",
                  !active && !done && "bg-bg-surface text-fg-subtle border-bg-border"
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : i + 1}
              </div>
              <span
                className={cn(
                  "text-[12px] font-medium tracking-tight",
                  active ? "text-fg" : done ? "text-fg-muted" : "text-fg-subtle"
                )}
              >
                {s.label}
              </span>
              {i < arr.length - 1 && <span className="h-px w-10 bg-bg-border" />}
            </div>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {/* STEP 1 — Build the assessment */}
        {step === "build" && (
          <motion.div
            key="build"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3 }}
          >
            <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight mb-3">
              Build your assessment.
            </h2>
            <p className="text-fg-muted max-w-xl mb-8">
              Pick the role you&apos;re assessing against and choose which competencies to
              include. We&apos;ll tailor the rest around your selection.
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Role */}
              <Card className="lg:col-span-1 h-fit">
                <CardHeader>
                  <CardTitle>Target role</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-1.5">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        onClick={() => setRole(r)}
                        className={cn(
                          "w-full text-left flex items-center justify-between rounded-lg border px-3.5 py-2.5 transition-all",
                          role === r
                            ? "border-accent bg-accent-subtle text-fg"
                            : "border-bg-border bg-bg-elevated/40 hover:border-bg-border-strong hover:bg-bg-elevated"
                        )}
                      >
                        <span className="text-[13px] font-medium tracking-tight">{r}</span>
                        {role === r && (
                          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-accent text-white">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Competency builder */}
              <Card className="lg:col-span-2">
                <CardHeader>
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                      Competencies
                    </CardTitle>
                  </div>
                  <span className="text-[11px] text-fg-subtle font-mono">
                    {selected.size}/{competencyLibrary.length} selected
                  </span>
                </CardHeader>
                <CardContent className="space-y-5">
                  {CATEGORIES.map((cat) => {
                    const items = competencyLibrary.filter((c) => c.category === cat);
                    if (!items.length) return null;
                    return (
                      <div key={cat}>
                        <div className="mb-2">
                          <Badge variant={categoryBadge[cat]}>{cat}</Badge>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {items.map((c) => {
                            const on = selected.has(c.id);
                            return (
                              <button
                                key={c.id}
                                onClick={() => toggleCompetency(c.id)}
                                className={cn(
                                  "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-all",
                                  on
                                    ? "border-accent/40 bg-accent-subtle/60"
                                    : "border-bg-border bg-bg-elevated/30 hover:border-bg-border-strong"
                                )}
                              >
                                <span
                                  className={cn(
                                    "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                                    on
                                      ? "bg-accent border-accent text-white"
                                      : "border-bg-border-strong"
                                  )}
                                >
                                  {on && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-[12px] font-medium text-fg leading-tight">
                                    {c.name}
                                  </span>
                                  <span className="block text-[10px] text-fg-subtle mt-0.5">
                                    Target: {proficiencyLabels[c.targetLevel]}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>

            <div className="mt-6 flex justify-end">
              <Button
                variant="primary"
                onClick={() => setStep("assess")}
                disabled={selected.size === 0}
              >
                {selected.size === 0 ? "Select at least one" : `Assess ${selected.size} competencies`}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </motion.div>
        )}

        {/* STEP 2 — Assessment */}
        {step === "assess" && (
          <motion.div
            key="assess"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3 }}
          >
            <div className="flex items-end justify-between mb-6 gap-4 flex-wrap">
              <div>
                <h2 className="text-2xl lg:text-3xl font-semibold tracking-tightest text-fg leading-tight mb-2">
                  Rate your current proficiency.
                </h2>
                <p className="text-fg-muted max-w-xl text-sm">
                  Choose the level that best reflects where you are{" "}
                  <span className="italic">today</span>.
                </p>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-1">
                  Progress
                </div>
                <div className="text-2xl font-semibold tracking-tightest text-fg leading-none">
                  {completedCount}
                  <span className="text-fg-subtle">/{totalCount}</span>
                </div>
              </div>
            </div>

            <Progress value={completionPct} className="mb-8" />

            <div className="space-y-3">
              {activeCompetencies.map((c, idx) => {
                const current = ratings[c.id];
                return (
                  <motion.div
                    key={c.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                  >
                    <Card>
                      <CardContent>
                        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 mb-1.5">
                              <Badge variant={categoryBadge[c.category]}>{c.category}</Badge>
                              <span className="text-[11px] text-fg-subtle">
                                Target: {proficiencyLabels[c.targetLevel]}
                              </span>
                            </div>
                            <h4 className="text-[15px] font-semibold tracking-tight text-fg">
                              {c.name}
                            </h4>
                            <p className="text-[12px] text-fg-muted mt-1 leading-relaxed">
                              {c.description}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-5 gap-1.5">
                          {([1, 2, 3, 4, 5] as Proficiency[]).map((lvl) => {
                            const sel = current === lvl;
                            return (
                              <button
                                key={lvl}
                                onClick={() => handleRate(c.id, lvl)}
                                className={cn(
                                  "rounded-md border py-2.5 px-2 transition-all text-center",
                                  sel
                                    ? "border-accent bg-accent-subtle"
                                    : "border-bg-border bg-bg-elevated/40 hover:border-bg-border-strong hover:bg-bg-elevated"
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-base font-semibold leading-none mb-1",
                                    sel ? "text-accent-fg" : "text-fg-muted"
                                  )}
                                >
                                  {lvl}
                                </div>
                                <div
                                  className={cn(
                                    "text-[9px] uppercase tracking-[0.1em] font-semibold",
                                    sel ? "text-fg" : "text-fg-subtle"
                                  )}
                                >
                                  {proficiencyLabels[lvl]}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </div>

            <div className="mt-8 flex items-center justify-between gap-4">
              <Button variant="ghost" onClick={() => setStep("build")}>
                <ChevronLeft className="h-3.5 w-3.5" />
                Back
              </Button>
              <Button
                variant="primary"
                onClick={() => setStep("results")}
                disabled={completedCount < totalCount}
              >
                {completedCount < totalCount
                  ? `Rate ${totalCount - completedCount} more`
                  : "See results"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </motion.div>
        )}

        {/* STEP 3 — Results */}
        {step === "results" && (
          <motion.div
            key="results"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3 }}
          >
            <div className="flex items-start justify-between gap-4 mb-8 flex-wrap">
              <div>
                <div className="inline-flex items-center gap-1.5 mb-3 text-accent-fg">
                  <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                  <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">
                    Analysis complete
                  </span>
                </div>
                <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight max-w-2xl">
                  Your capability map & next steps.
                </h2>
                <p className="text-fg-muted mt-3 max-w-xl text-sm">
                  Based on your role as <span className="text-fg font-medium">{role}</span>,
                  across {totalCount} competencies.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleReset}>
                <RotateCcw className="h-3 w-3" />
                Restart
              </Button>
            </div>

            {/* Competency map */}
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>Competency Map</CardTitle>
                <span className="text-[11px] text-fg-subtle">
                  Current vs target by category
                </span>
              </CardHeader>
              <CardContent className="space-y-5">
                {CATEGORIES.map((cat) => {
                  const items = results.filter((r) => r.category === cat);
                  if (!items.length) return null;
                  return (
                    <div key={cat}>
                      <div className="mb-2">
                        <Badge variant={categoryBadge[cat]}>{cat}</Badge>
                      </div>
                      <div className="space-y-3">
                        {items.map((r) => (
                          <div key={r.id} className="grid grid-cols-12 items-center gap-3">
                            <div className="col-span-12 sm:col-span-4 text-[12px] text-fg truncate">
                              {r.name}
                            </div>
                            <div className="col-span-9 sm:col-span-6">
                              <div className="relative h-2 w-full rounded-full bg-bg-elevated overflow-hidden">
                                {/* target marker track */}
                                <div
                                  className="absolute inset-y-0 left-0 rounded-full bg-accent/25"
                                  style={{ width: `${(r.targetLevel / 5) * 100}%` }}
                                />
                                <div
                                  className="absolute inset-y-0 left-0 rounded-full bg-accent"
                                  style={{ width: `${(r.currentLevel / 5) * 100}%` }}
                                />
                              </div>
                            </div>
                            <div className="col-span-3 sm:col-span-2 text-right font-mono text-[11px] text-fg-muted">
                              {r.currentLevel}<span className="text-fg-dim">/{r.targetLevel}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                <div className="flex items-center gap-3 pt-1 text-[10px] text-fg-subtle">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-accent" /> Current
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-accent/25" /> Target
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Prioritized gaps */}
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>Prioritized Gaps</CardTitle>
                <span className="text-[11px] text-fg-subtle">
                  {results.filter((r) => r.gap > 0).length} gaps identified
                </span>
              </CardHeader>
              <div>
                {results.map((r, i) => (
                  <motion.div
                    key={r.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="grid grid-cols-12 items-center gap-3 px-5 py-3 border-b border-bg-border last:border-0 hover:bg-bg-elevated/40 transition-colors"
                  >
                    <div className="col-span-12 md:col-span-5">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-mono text-[11px] text-fg-subtle">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <h5 className="text-[13px] font-semibold tracking-tight text-fg">
                          {r.name}
                        </h5>
                      </div>
                      <p className="text-[11px] text-fg-subtle ml-6">{r.category}</p>
                    </div>
                    <div className="col-span-6 md:col-span-3">
                      <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-0.5">
                        Level
                      </div>
                      <div className="text-[12px] text-fg-muted">
                        <span className="font-mono">{r.currentLevel}</span>
                        <span className="text-fg-dim mx-1.5">→</span>
                        <span className="font-mono text-accent-fg font-semibold">{r.targetLevel}</span>
                      </div>
                    </div>
                    <div className="col-span-3 md:col-span-2">
                      <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-0.5">
                        Gap
                      </div>
                      <div className="text-base font-semibold text-fg">
                        {r.gap > 0 ? `+${r.gap}` : "—"}
                      </div>
                    </div>
                    <div className="col-span-3 md:col-span-2 flex justify-end">
                      {r.gap === 0 ? (
                        <Badge variant="success">On target</Badge>
                      ) : (
                        <Badge variant={r.priority}>{r.priority}</Badge>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            </Card>

            {/* AI development recommendations */}
            {recommendations.length > 0 && (
              <div className="mb-6">
                <div className="flex items-center gap-1.5 mb-3 text-accent-fg">
                  <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                  <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">
                    AI development recommendations
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {recommendations.map((rec, i) => (
                    <motion.div
                      key={rec.competency}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.06 }}
                    >
                      <Card className="h-full">
                        <CardContent>
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <h4 className="text-[14px] font-semibold tracking-tight text-fg">
                              {rec.competency}
                            </h4>
                            <Badge variant={rec.priority}>{rec.priority}</Badge>
                          </div>
                          <p className="text-[12px] text-fg-muted leading-relaxed mb-3">
                            {rec.rationale}
                          </p>
                          <div className="space-y-2">
                            {[
                              { tag: "70", sub: "Experiential", text: rec.method.experiential },
                              { tag: "20", sub: "Social", text: rec.method.social },
                              { tag: "10", sub: "Formal", text: rec.method.formal },
                            ].map((m) => (
                              <div key={m.tag} className="flex items-start gap-2.5">
                                <span className="font-mono text-[10px] font-semibold text-accent-fg bg-accent-subtle rounded px-1.5 py-0.5 mt-0.5 shrink-0">
                                  {m.tag}
                                </span>
                                <p className="text-[12px] text-fg leading-relaxed">{m.text}</p>
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

            {/* Generate IDP CTA */}
            <Card className="border-accent/30 bg-gradient-to-br from-accent-subtle to-bg-surface relative overflow-hidden glow-border">
              <div className="absolute inset-0 bg-grid opacity-30 pointer-events-none" />
              <div className="absolute -top-32 -right-32 h-64 w-64 rounded-full bg-accent/20 blur-3xl pointer-events-none" />
              <CardContent className="relative">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-accent-fg mb-2">
                      <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
                      <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">
                        Next step
                      </span>
                    </div>
                    <h4 className="text-xl font-semibold tracking-tight text-fg leading-tight">
                      Turn these into your Development Plan
                    </h4>
                    <p className="text-fg-muted mt-1.5 max-w-xl text-sm leading-relaxed">
                      We&apos;ll seed a 70:20:10 plan from these recommendations. Edit goals,
                      methods, and deadlines before saving.
                    </p>
                  </div>
                  <Link href="/development">
                    <Button variant="primary" size="lg">
                      Generate IDP
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </AppShell>
  );
}
