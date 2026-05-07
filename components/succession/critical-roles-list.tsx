"use client";

import { motion } from "framer-motion";
import { AlertTriangle, ChevronRight, UserCircle2 } from "lucide-react";
import { criticalRoles } from "@/lib/mock-data";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const riskBadgeMap = {
  low: "success",
  medium: "warning",
  high: "warning",
  critical: "danger",
} as const;

const readinessLabel = {
  ready_now: "Ready now",
  ready_1_2: "1-2 yrs",
  ready_3_5: "3-5 yrs",
  not_ready: "Not ready",
};

export function CriticalRolesList() {
  return (
    <ul className="divide-y divide-bg-border">
      {criticalRoles.map((role, idx) => (
        <motion.li
          key={role.id}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: idx * 0.05 }}
          className="px-5 py-4 hover:bg-bg-elevated/40 transition-colors group"
        >
          <div className="flex items-start gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <h4 className="text-[14px] font-semibold tracking-tight text-fg">
                  {role.title}
                </h4>
                <Badge variant={riskBadgeMap[role.riskLevel]}>
                  {role.riskLevel === "critical" && (
                    <AlertTriangle className="h-2.5 w-2.5" strokeWidth={2.5} />
                  )}
                  {role.riskLevel}
                </Badge>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-fg-subtle mb-3">
                <span>{role.department}</span>
                <span className="text-fg-dim">·</span>
                <span className="inline-flex items-center gap-1">
                  <UserCircle2 className="h-3 w-3" strokeWidth={1.75} />
                  {role.incumbent === "Vacant" ? (
                    <span className="text-danger-fg italic">Vacant</span>
                  ) : (
                    role.incumbent
                  )}
                </span>
              </div>

              {/* Successors */}
              <div>
                <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-1.5">
                  Successor pipeline ({role.successors.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {role.successors.length === 0 && (
                    <span className="text-[12px] text-danger-fg italic">
                      No successors identified
                    </span>
                  )}
                  {role.successors.map((s, i) => (
                    <div
                      key={i}
                      className="inline-flex items-center gap-1.5 rounded-md border border-bg-border bg-bg-elevated/60 px-2 py-1 text-[11px]"
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          s.readiness === "ready_now" && "bg-success",
                          s.readiness === "ready_1_2" && "bg-info",
                          s.readiness === "ready_3_5" && "bg-fg-subtle"
                        )}
                      />
                      <span className="text-fg font-medium">{s.name}</span>
                      <span className="text-fg-subtle">·</span>
                      <span className="text-fg-muted">
                        {readinessLabel[s.readiness]}
                      </span>
                      <span className="font-mono text-accent-fg">{s.match}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <ChevronRight className="h-4 w-4 text-fg-subtle group-hover:text-fg group-hover:translate-x-0.5 transition-all mt-1" />
          </div>
        </motion.li>
      ))}
    </ul>
  );
}
