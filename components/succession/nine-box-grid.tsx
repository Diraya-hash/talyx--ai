"use client";

// 9-box grid. Placements come from approved talent assessments (see
// server/services/talent.ts talentGrid); the component only renders them.

import Link from "next/link";
import { motion } from "framer-motion";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

export type GridPerson = {
  id: string;
  employeeId: string;
  name: string;
  subtitle: string;
  /** 1 low · 2 medium · 3 high */
  performanceBand: number;
  potentialBand: number;
  detail: string;
};

const tones: Record<number, string> = {
  1: "bg-bg-elevated text-fg-subtle",
  2: "bg-bg-elevated text-fg-muted",
  3: "bg-bg-elevated text-fg",
  4: "bg-warning-subtle/50 text-warning-fg",
  5: "bg-info-subtle/50 text-info-fg",
  6: "bg-info-subtle text-info-fg",
  7: "bg-warning-subtle text-warning-fg",
  8: "bg-accent-subtle/60 text-accent-fg",
  9: "bg-accent-subtle text-accent-fg",
};

const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

export function NineBoxGrid({
  people,
  boxLabels,
  axis,
}: {
  people: GridPerson[];
  boxLabels: Record<number, string>;
  axis: { performance: string; potential: string; low: string; medium: string; high: string };
}) {
  const potentials = [3, 2, 1];
  const performances = [1, 2, 3];

  return (
    <TooltipPrimitive.Provider delayDuration={150}>
      <div className="relative" data-testid="nine-box">
        <div className="flex">
          <div className="flex flex-col items-center justify-center pe-3 pb-8">
            <div className="text-[10px] uppercase tracking-[0.18em] text-fg-subtle font-semibold transform -rotate-90 whitespace-nowrap origin-center">
              {axis.potential}
            </div>
          </div>

          <div className="flex-1">
            <div className="grid grid-cols-3 gap-2">
              {potentials.map((p) =>
                performances.map((perf) => {
                  const box = (p - 1) * 3 + perf;
                  const cell = people.filter((e) => e.potentialBand === p && e.performanceBand === perf);
                  return (
                    <motion.div
                      key={box}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.3, delay: (3 - p) * 0.06 + (perf - 1) * 0.04 }}
                      className={cn(
                        "relative rounded-lg border border-bg-border min-h-[120px] p-2.5 group transition-all hover:border-bg-border-strong",
                        box === 9 && "border-accent/30 bg-accent-subtle/30"
                      )}
                    >
                      <div className={cn("inline-block text-[9px] uppercase tracking-[0.1em] font-semibold rounded px-1.5 py-0.5 mb-2", tones[box])}>
                        {box} {boxLabels[box]}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {cell.map((emp) => (
                          <TooltipPrimitive.Root key={emp.id}>
                            <TooltipPrimitive.Trigger asChild>
                              <Link href={`/people/${emp.employeeId}`} className="relative" aria-label={emp.name}>
                                <Avatar
                                  initials={initials(emp.name)}
                                  gradient="from-teal-600 to-emerald-500"
                                  size="sm"
                                  className="ring-2 ring-bg-surface hover:ring-accent transition-all cursor-pointer"
                                />
                              </Link>
                            </TooltipPrimitive.Trigger>
                            <TooltipPrimitive.Portal>
                              <TooltipPrimitive.Content
                                side="top"
                                sideOffset={6}
                                className="z-50 rounded-lg border border-bg-border bg-bg-elevated px-3 py-2 text-xs shadow-elevated animate-fade-in"
                              >
                                <div className="font-medium text-fg">{emp.name}</div>
                                <div className="text-fg-muted text-[11px]">{emp.subtitle}</div>
                                <div className="text-fg-subtle text-[11px]">{emp.detail}</div>
                                <TooltipPrimitive.Arrow className="fill-bg-border" />
                              </TooltipPrimitive.Content>
                            </TooltipPrimitive.Portal>
                          </TooltipPrimitive.Root>
                        ))}
                      </div>
                      {cell.length === 0 && <div className="text-[10px] text-fg-dim italic">—</div>}
                    </motion.div>
                  );
                })
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 mt-3">
              {[axis.low, axis.medium, axis.high].map((l) => (
                <div key={l} className="text-center text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
                  {l}
                </div>
              ))}
            </div>
            <div className="text-center text-[10px] uppercase tracking-[0.18em] text-fg-subtle font-semibold mt-2">{axis.performance}</div>
          </div>
        </div>
      </div>
    </TooltipPrimitive.Provider>
  );
}
