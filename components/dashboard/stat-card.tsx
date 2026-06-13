"use client";

import { motion } from "framer-motion";
import { LucideIcon, TrendingUp, TrendingDown } from "lucide-react";
import { Sparkline } from "@/components/ui/sparkline";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string | number;
  delta?: { value: string; positive: boolean };
  icon?: LucideIcon;
  spark?: number[];
  sparkColor?: string;
  delay?: number;
}

export function StatCard({
  label,
  value,
  delta,
  icon: Icon,
  spark,
  sparkColor = "#2E8B7A",
  delay = 0,
}: StatCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
      className="group relative rounded-xl border border-bg-border bg-bg-surface p-4 hover:border-bg-border-strong hover:bg-bg-elevated/50 transition-all"
    >
      <div className="flex items-start justify-between mb-3">
        <div className="text-[11px] text-fg-muted font-medium tracking-tight">
          {label}
        </div>
        {Icon && (
          <Icon className="h-3.5 w-3.5 text-fg-subtle" strokeWidth={1.75} />
        )}
      </div>

      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold tracking-tightest text-fg leading-none">
            {value}
          </div>
          {delta && (
            <div
              className={cn(
                "mt-2 inline-flex items-center gap-1 text-[11px] font-medium",
                delta.positive ? "text-success-fg" : "text-danger-fg"
              )}
            >
              {delta.positive ? (
                <TrendingUp className="h-3 w-3" strokeWidth={2} />
              ) : (
                <TrendingDown className="h-3 w-3" strokeWidth={2} />
              )}
              {delta.value}
            </div>
          )}
        </div>

        {spark && (
          <div className="opacity-60 group-hover:opacity-100 transition-opacity">
            <Sparkline data={spark} color={sparkColor} />
          </div>
        )}
      </div>
    </motion.div>
  );
}
