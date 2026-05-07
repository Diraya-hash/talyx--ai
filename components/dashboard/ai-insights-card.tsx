"use client";

import { motion } from "framer-motion";
import { Sparkles, ArrowRight } from "lucide-react";
import { aiInsights } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export function AIInsightsCard() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="relative rounded-xl border border-accent/20 bg-gradient-to-br from-accent-subtle via-bg-surface to-bg-surface overflow-hidden glow-border"
    >
      <div className="absolute inset-0 bg-grid opacity-30 pointer-events-none" />
      <div className="absolute -top-24 -right-24 h-48 w-48 rounded-full bg-accent/20 blur-3xl pointer-events-none" />

      <div className="relative p-5">
        <div className="flex items-center gap-2 mb-4">
          <div className="relative">
            <Sparkles className="h-4 w-4 text-accent" strokeWidth={2} />
            <div className="absolute inset-0 blur-md bg-accent/40 -z-10" />
          </div>
          <span className="text-[11px] uppercase tracking-[0.14em] text-accent-fg font-semibold">
            AI Insights
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-[10px] text-fg-subtle">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-soft" />
            Live
          </span>
        </div>

        <ul className="space-y-3">
          {aiInsights.map((insight, i) => (
            <motion.li
              key={insight.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 + i * 0.1 }}
              className="group flex gap-3 cursor-pointer"
            >
              <span
                className={cn(
                  "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                  insight.priority === "high"
                    ? "bg-amber-400"
                    : "bg-fg-subtle"
                )}
              />
              <p className="text-[13px] text-fg leading-relaxed flex-1 group-hover:text-fg transition-colors">
                {insight.text}
              </p>
              <ArrowRight
                className="h-3.5 w-3.5 text-fg-subtle group-hover:text-accent group-hover:translate-x-0.5 transition-all mt-1"
                strokeWidth={2}
              />
            </motion.li>
          ))}
        </ul>

        <button className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-medium text-accent-fg hover:text-white transition-colors">
          Open AI Assistant
          <ArrowRight className="h-3 w-3" strokeWidth={2} />
        </button>
      </div>
    </motion.div>
  );
}
