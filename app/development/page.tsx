"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Calendar,
  Download,
  Share2,
  ChevronDown,
  Circle,
  Clock,
  CheckCircle2,
  Plus,
  Sparkles,
  Compass,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  activeIDP,
  proficiencyLabels,
  type DevelopmentGoal,
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

const statusConfig = {
  not_started: { label: "Not started", icon: Circle, variant: "default" as const },
  in_progress: { label: "In progress", icon: Clock, variant: "warning" as const },
  completed: { label: "Completed", icon: CheckCircle2, variant: "success" as const },
};

export default function DevelopmentPage() {
  const [goals, setGoals] = useState<DevelopmentGoal[]>(activeIDP);
  const [expandedId, setExpandedId] = useState<string | null>(goals[0]?.id ?? null);

  function cycleStatus(id: string) {
    setGoals((prev) =>
      prev.map((g) => {
        if (g.id !== id) return g;
        const order: DevelopmentGoal["status"][] = [
          "not_started",
          "in_progress",
          "completed",
        ];
        const next = order[(order.indexOf(g.status) + 1) % order.length];
        const progress =
          next === "not_started" ? 0 : next === "completed" ? 100 : g.progress || 25;
        return { ...g, status: next, progress };
      })
    );
  }

  const overallProgress = Math.round(
    goals.reduce((sum, g) => sum + g.progress, 0) / Math.max(1, goals.length)
  );
  const completed = goals.filter((g) => g.status === "completed").length;
  const inProgress = goals.filter((g) => g.status === "in_progress").length;

  return (
    <AppShell
      title="Talent Development"
      subtitle="Individual Development Plan"
      breadcrumb="Development"
    >
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <p className="text-xs text-fg-muted mb-2">Cycle · 2026 Q2 – Q4</p>
          <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
            Four goals.{" "}
            <span className="text-fg-muted italic font-normal">One trajectory.</span>
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Share2 className="h-3.5 w-3.5" />
            Share
          </Button>
          <Button variant="primary" size="sm">
            <Download className="h-3.5 w-3.5" />
            Export PDF
          </Button>
        </div>
      </motion.section>

      {/* Stats strip */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-px rounded-xl border border-bg-border overflow-hidden bg-bg-border mb-8">
        {[
          { label: "Overall progress", value: `${overallProgress}%`, accent: true },
          { label: "Total goals", value: goals.length.toString() },
          { label: "In progress", value: inProgress.toString() },
          { label: "Completed", value: completed.toString() },
        ].map((s, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: i * 0.05 }}
            className="bg-bg-surface px-5 py-4"
          >
            <div className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-2">
              {s.label}
            </div>
            <div
              className={cn(
                "text-2xl font-semibold tracking-tightest leading-none",
                s.accent ? "text-accent-fg" : "text-fg"
              )}
            >
              {s.value}
            </div>
          </motion.div>
        ))}
      </section>

      {/* AI Recommendation */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="mb-8"
      >
        <div className="relative rounded-xl border border-accent/20 bg-gradient-to-br from-accent-subtle via-bg-surface to-bg-surface overflow-hidden glow-border">
          <div className="absolute inset-0 bg-grid opacity-30 pointer-events-none" />
          <div className="absolute -top-24 -right-24 h-48 w-48 rounded-full bg-accent/20 blur-3xl pointer-events-none" />
          <div className="relative p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="relative">
                <Sparkles className="h-4 w-4 text-accent mt-0.5" strokeWidth={2} />
                <div className="absolute inset-0 blur-md bg-accent/40 -z-10" />
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] text-accent-fg font-semibold mb-1">
                  AI Recommendation
                </div>
                <p className="text-[14px] text-fg leading-snug max-w-2xl">
                  Based on your role and recent assessments, prioritize{" "}
                  <span className="font-semibold">AI in Learning</span> and{" "}
                  <span className="font-semibold">Data-Driven Decision Making</span>{" "}
                  this quarter — both are gating skills for your next career step.
                </p>
              </div>
            </div>
            <Button variant="primary" size="sm">
              Apply suggestions
            </Button>
          </div>
        </div>
      </motion.div>

      {/* Goals */}
      <section className="space-y-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-base font-semibold tracking-tight text-fg">
            Development Goals
          </h3>
          <Button variant="ghost" size="sm">
            <Plus className="h-3.5 w-3.5" />
            Add goal
          </Button>
        </div>

        {goals.map((goal, idx) => {
          const expanded = expandedId === goal.id;
          const Status = statusConfig[goal.status];
          const StatusIcon = Status.icon;

          return (
            <motion.div
              key={goal.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.06 }}
            >
              <Card className="overflow-hidden">
                <button
                  onClick={() => setExpandedId(expanded ? null : goal.id)}
                  className="w-full text-left px-5 py-4 hover:bg-bg-elevated/40 transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="font-mono text-[11px] text-fg-subtle shrink-0">
                      {String(idx + 1).padStart(2, "0")}
                    </span>

                    <div className="flex-1 min-w-[240px]">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge variant={goal.priority}>{goal.priority}</Badge>
                        <span className="text-[11px] text-fg-subtle inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> {goal.deadline}
                        </span>
                      </div>
                      <h4 className="text-[15px] font-semibold tracking-tight text-fg leading-tight">
                        {goal.competencyName}
                      </h4>
                      <p className="text-[11px] text-fg-subtle mt-0.5">
                        {proficiencyLabels[goal.currentLevel]} →{" "}
                        <span className="text-accent-fg font-semibold">
                          {proficiencyLabels[goal.targetLevel]}
                        </span>
                      </p>
                    </div>

                    <div className="hidden md:block w-32">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
                          Progress
                        </span>
                        <span className="text-[11px] font-mono text-fg">
                          {goal.progress}%
                        </span>
                      </div>
                      <Progress value={goal.progress} />
                    </div>

                    <div
                      role="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleStatus(goal.id);
                      }}
                      className="cursor-pointer select-none"
                    >
                      <Badge variant={Status.variant}>
                        <StatusIcon className="h-3 w-3" strokeWidth={2.5} />
                        {Status.label}
                      </Badge>
                    </div>

                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-fg-subtle shrink-0 transition-transform",
                        expanded && "rotate-180"
                      )}
                    />
                  </div>
                </button>

                <AnimatePresence>
                  {expanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25 }}
                      className="overflow-hidden border-t border-bg-border bg-bg/40"
                    >
                      <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-3">
                        {[
                          { label: "70 · Experiential", sub: "Learning by doing", text: goal.method.experiential },
                          { label: "20 · Social", sub: "Learning from others", text: goal.method.social },
                          { label: "10 · Formal", sub: "Structured learning", text: goal.method.formal },
                        ].map((m, i) => (
                          <div
                            key={i}
                            className="rounded-lg border border-bg-border bg-bg-surface p-4"
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent-fg font-semibold mb-1">
                              {m.label}
                            </div>
                            <div className="text-[11px] text-fg-subtle mb-2.5">{m.sub}</div>
                            <p className="text-[12px] text-fg leading-relaxed">{m.text}</p>
                            <button className="mt-3 text-[11px] text-fg-muted hover:text-fg font-medium underline underline-offset-4 decoration-fg-dim">
                              Edit
                            </button>
                          </div>
                        ))}
                      </div>

                      <div className="px-5 pb-5 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-[11px] text-fg-subtle">
                          Click the status badge to cycle through states.
                        </p>
                        <div className="flex gap-2">
                          <Button variant="ghost" size="sm">Edit goal</Button>
                          <Button variant="outline" size="sm">Add reflection</Button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Card>
            </motion.div>
          );
        })}
      </section>

      {/* Footer */}
      <section className="mt-10 rounded-xl border border-dashed border-bg-border-strong p-6 text-center bg-bg-surface/40">
        <Compass className="h-6 w-6 text-fg-subtle mx-auto mb-3" strokeWidth={1.5} />
        <p className="text-sm text-fg-muted leading-relaxed max-w-xl mx-auto">
          Your plan is reviewed quarterly. Update goal status as you progress and
          reflect on what you've learned to make future analyses sharper.
        </p>
      </section>
    </AppShell>
  );
}
