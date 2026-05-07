"use client";

import { motion } from "framer-motion";
import { employees, type Employee } from "@/lib/mock-data";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

// Box labels (performance × potential)
const boxLabels: Record<string, { label: string; tone: string }> = {
  "1-1": { label: "Inconsistent Player", tone: "bg-bg-elevated text-fg-subtle" },
  "1-2": { label: "Effective", tone: "bg-bg-elevated text-fg-muted" },
  "1-3": { label: "Trusted Pro", tone: "bg-bg-elevated text-fg" },
  "2-1": { label: "Inconsistent Performer", tone: "bg-warning-subtle/50 text-warning-fg" },
  "2-2": { label: "Core Employee", tone: "bg-info-subtle/50 text-info-fg" },
  "2-3": { label: "High Performer", tone: "bg-info-subtle text-info-fg" },
  "3-1": { label: "Enigma", tone: "bg-warning-subtle text-warning-fg" },
  "3-2": { label: "Growth Employee", tone: "bg-accent-subtle/60 text-accent-fg" },
  "3-3": { label: "Top Talent", tone: "bg-accent-subtle text-accent-fg" },
};

function getBoxKey(potential: number, performance: number) {
  return `${potential}-${performance}`;
}

export function NineBoxGrid() {
  // Group employees by box
  const grid: Record<string, Employee[]> = {};
  employees.forEach((e) => {
    const key = getBoxKey(e.potential, e.performance);
    if (!grid[key]) grid[key] = [];
    grid[key].push(e);
  });

  // Render rows top-to-bottom: high potential first
  const potentials = [3, 2, 1];
  const performances = [1, 2, 3];

  return (
    <TooltipPrimitive.Provider delayDuration={150}>
      <div className="relative">
        <div className="flex">
          {/* Y-axis label */}
          <div className="flex flex-col items-center justify-center pr-3 pb-8">
            <div className="text-[10px] uppercase tracking-[0.18em] text-fg-subtle font-semibold transform -rotate-90 whitespace-nowrap origin-center">
              Potential →
            </div>
          </div>

          <div className="flex-1">
            {/* Grid */}
            <div className="grid grid-cols-3 gap-2">
              {potentials.map((p) =>
                performances.map((perf) => {
                  const key = getBoxKey(p, perf);
                  const cellEmployees = grid[key] || [];
                  const meta = boxLabels[key];

                  return (
                    <motion.div
                      key={key}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.3, delay: (3 - p) * 0.06 + (perf - 1) * 0.04 }}
                      className={cn(
                        "relative rounded-lg border border-bg-border min-h-[120px] p-2.5 group transition-all hover:border-bg-border-strong",
                        p === 3 && perf === 3 && "border-accent/30 bg-accent-subtle/30"
                      )}
                    >
                      <div
                        className={cn(
                          "inline-block text-[9px] uppercase tracking-[0.1em] font-semibold rounded px-1.5 py-0.5 mb-2",
                          meta.tone
                        )}
                      >
                        {meta.label}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {cellEmployees.map((emp) => (
                          <TooltipPrimitive.Root key={emp.id}>
                            <TooltipPrimitive.Trigger asChild>
                              <button className="relative">
                                <Avatar
                                  initials={emp.initials}
                                  gradient={emp.avatarColor}
                                  size="sm"
                                  className="ring-2 ring-bg-surface hover:ring-accent transition-all cursor-pointer"
                                />
                                {emp.isHiPo && (
                                  <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent ring-2 ring-bg-surface" />
                                )}
                              </button>
                            </TooltipPrimitive.Trigger>
                            <TooltipPrimitive.Portal>
                              <TooltipPrimitive.Content
                                side="top"
                                sideOffset={6}
                                className="z-50 rounded-lg border border-bg-border bg-bg-elevated px-3 py-2 text-xs shadow-elevated animate-fade-in"
                              >
                                <div className="font-medium text-fg">{emp.name}</div>
                                <div className="text-fg-muted text-[11px]">{emp.role}</div>
                                <TooltipPrimitive.Arrow className="fill-bg-border" />
                              </TooltipPrimitive.Content>
                            </TooltipPrimitive.Portal>
                          </TooltipPrimitive.Root>
                        ))}
                      </div>
                      {cellEmployees.length === 0 && (
                        <div className="text-[10px] text-fg-dim italic">—</div>
                      )}
                    </motion.div>
                  );
                })
              )}
            </div>

            {/* X-axis label */}
            <div className="grid grid-cols-3 gap-2 mt-3">
              <div className="text-center text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
                Low
              </div>
              <div className="text-center text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
                Medium
              </div>
              <div className="text-center text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
                High
              </div>
            </div>
            <div className="text-center text-[10px] uppercase tracking-[0.18em] text-fg-subtle font-semibold mt-2">
              Performance →
            </div>
          </div>
        </div>
      </div>
    </TooltipPrimitive.Provider>
  );
}
