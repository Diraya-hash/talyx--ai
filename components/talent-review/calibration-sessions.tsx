"use client";

import { motion } from "framer-motion";
import { Users, CalendarDays, CheckCircle2, ArrowRight } from "lucide-react";
import { calibrationSessions, type CalibrationSession } from "@/lib/mock-data";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

const statusMap: Record<
  CalibrationSession["status"],
  { label: string; variant: "success" | "warning" | "default" }
> = {
  completed: { label: "Completed", variant: "success" },
  in_progress: { label: "In progress", variant: "warning" },
  scheduled: { label: "Scheduled", variant: "default" },
};

export function CalibrationSessions() {
  return (
    <ul className="divide-y divide-bg-border">
      {calibrationSessions.map((s, idx) => {
        const status = statusMap[s.status];
        const pct = Math.round((s.calibrated / s.total) * 100);
        return (
          <motion.li
            key={s.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05 }}
            className="px-5 py-4 hover:bg-bg-elevated/40 transition-colors group"
          >
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <h4 className="text-[14px] font-semibold tracking-tight text-fg">
                    {s.name}
                  </h4>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-fg-subtle mb-3 flex-wrap">
                  <span>{s.scope}</span>
                  <span className="text-fg-dim">·</span>
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3 w-3" strokeWidth={1.75} />
                    {s.date}
                  </span>
                  <span className="text-fg-dim">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3 w-3" strokeWidth={1.75} />
                    {s.participants} panelists
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
                        Calibrated
                      </span>
                      <span className="font-mono text-[11px] text-fg">
                        {s.calibrated}/{s.total}
                      </span>
                    </div>
                    <Progress value={pct} />
                  </div>
                  <div className="flex items-end">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-fg-muted">
                      <CheckCircle2 className="h-3.5 w-3.5 text-success-fg" strokeWidth={2} />
                      {s.agreements} rating change{s.agreements === 1 ? "" : "s"} agreed
                    </span>
                  </div>
                </div>
              </div>

              <ArrowRight className="h-4 w-4 text-fg-subtle group-hover:text-fg group-hover:translate-x-0.5 transition-all mt-1 shrink-0" />
            </div>
          </motion.li>
        );
      })}
    </ul>
  );
}
