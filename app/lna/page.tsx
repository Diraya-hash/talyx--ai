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
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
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
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

const ROLES = [
  "Senior Specialist, L&D",
  "L&D Manager",
  "HR Business Partner",
  "Capability Lead",
  "Talent Development Director",
];

export default function LNAPage() {
  const [step, setStep] = useState<"role" | "assess" | "results">("role");
  const [role, setRole] = useState(ROLES[0]);
  const [ratings, setRatings] = useState<Record<string, Proficiency>>({});

  const completedCount = Object.keys(ratings).length;
  const totalCount = competencyLibrary.length;
  const completionPct = (completedCount / totalCount) * 100;

  const results = useMemo(() => {
    return competencyLibrary
      .map((c) => {
        const current = ratings[c.id] ?? 1;
        const gap = calculateGap(current, c.targetLevel);
        return {
          ...c,
          currentLevel: current,
          gap,
          priority: gapPriority(gap),
        };
      })
      .sort((a, b) => b.gap - a.gap);
  }, [ratings]);

  function handleRate(competencyId: string, level: Proficiency) {
    setRatings((prev) => ({ ...prev, [competencyId]: level }));
  }

  function handleReset() {
    setRatings({});
    setStep("role");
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
          { id: "role", label: "Role" },
          { id: "assess", label: "Assess" },
          { id: "results", label: "Results" },
        ].map((s, i, arr) => {
          const active = step === s.id;
          const done =
            (step === "assess" && s.id === "role") ||
            (step === "results" && s.id !== "results");
          return (
            <div key={s.id} className="flex items-center gap-3">
              <div
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold transition-all",
                  active &&
                    "bg-accent text-white border-accent shadow-glow",
                  done && "bg-success-subtle text-success-fg border-success/30",
                  !active &&
                    !done &&
                    "bg-bg-surface text-fg-subtle border-bg-border"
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
              {i < arr.length - 1 && (
                <span className="h-px w-10 bg-bg-border" />
              )}
            </div>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {/* STEP 1 — Role */}
        {step === "role" && (
          <motion.div
            key="role"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3 }}
          >
            <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight mb-3">
              Let's begin with your role.
            </h2>
            <p className="text-fg-muted max-w-xl mb-8">
              We'll tailor the assessment around the competencies that matter most.
              You can always re-run the analysis later.
            </p>

            <Card className="max-w-2xl">
              <CardContent>
                <label className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-3 block">
                  Select your role
                </label>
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

                <div className="mt-6 flex justify-end">
                  <Button variant="primary" onClick={() => setStep("assess")}>
                    Continue
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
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
              {competencyLibrary.map((c, idx) => {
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
                              <Badge variant="info">{c.category}</Badge>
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
                            const selected = current === lvl;
                            return (
                              <button
                                key={lvl}
                                onClick={() => handleRate(c.id, lvl)}
                                className={cn(
                                  "rounded-md border py-2.5 px-2 transition-all text-center",
                                  selected
                                    ? "border-accent bg-accent-subtle"
                                    : "border-bg-border bg-bg-elevated/40 hover:border-bg-border-strong hover:bg-bg-elevated"
                                )}
                              >
                                <div
                                  className={cn(
                                    "text-base font-semibold leading-none mb-1",
                                    selected ? "text-accent-fg" : "text-fg-muted"
                                  )}
                                >
                                  {lvl}
                                </div>
                                <div
                                  className={cn(
                                    "text-[9px] uppercase tracking-[0.1em] font-semibold",
                                    selected ? "text-fg" : "text-fg-subtle"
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
              <Button variant="ghost" onClick={() => setStep("role")}>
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
                  Your top capability gaps.
                </h2>
                <p className="text-fg-muted mt-3 max-w-xl text-sm">
                  Based on your role as <span className="text-fg font-medium">{role}</span>,
                  ranked by gap size.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleReset}>
                <RotateCcw className="h-3 w-3" />
                Restart
              </Button>
            </div>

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
                        <span className="font-mono text-accent-fg font-semibold">
                          {r.targetLevel}
                        </span>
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
                      Generate your Individual Development Plan
                    </h4>
                    <p className="text-fg-muted mt-1.5 max-w-xl text-sm leading-relaxed">
                      We'll auto-draft a 70:20:10 plan targeting your top gaps. Edit goals,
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
