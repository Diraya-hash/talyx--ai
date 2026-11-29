// Shared presentational helpers for workflow screens (server-safe).

import { Info } from "lucide-react";
import { Badge, type BadgeProps } from "./badge";
import { cn } from "@/lib/utils";

type Variant = NonNullable<BadgeProps["variant"]>;

const STATUS_VARIANT: Record<string, Variant> = {
  draft: "default",
  goal_setting: "info",
  in_review: "warning",
  calibration: "accent",
  closed: "outline",
  not_started: "default",
  self_submitted: "info",
  manager_submitted: "accent",
  calibrated: "accent",
  finalized: "success",
  submitted: "warning",
  nominated: "warning",
  proposed: "warning",
  approved: "success",
  active: "success",
  completed: "success",
  achieved: "success",
  in_progress: "info",
  blocked: "danger",
  rejected: "danger",
  cancelled: "outline",
  withdrawn: "outline",
  removed: "outline",
  completed_successful: "success",
  completed_unsuccessful: "danger",
  critical: "danger",
  high: "danger",
  medium: "warning",
  low: "success",
};

export function StatusBadge({ status, label, className }: { status: string; label: string; className?: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status] ?? "default"} className={className}>
      {label}
    </Badge>
  );
}

export function SampleDataBanner({ title, body }: { title: string; body: string }) {
  return (
    <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-subtle px-4 py-3" data-testid="sample-data-banner">
      <Info className="h-4 w-4 mt-0.5 text-warning-fg shrink-0" strokeWidth={2} />
      <div className="text-[12px] leading-relaxed text-warning-fg">
        <span className="font-semibold">{title}.</span> {body}
      </div>
    </div>
  );
}

export function EmptyState({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("rounded-lg border border-dashed border-bg-border px-4 py-6 text-center text-[12px] text-fg-subtle", className)}>{children}</div>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "danger" | "warning" | "success" }) {
  return (
    <div className="rounded-xl border border-bg-border bg-bg-surface p-4 shadow-card">
      <div className="text-[11px] font-medium text-fg-subtle">{label}</div>
      <div
        className={cn(
          "mt-1.5 text-2xl font-semibold tracking-tight font-mono",
          tone === "danger" ? "text-danger-fg" : tone === "warning" ? "text-warning-fg" : tone === "success" ? "text-success-fg" : "text-fg"
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-[11px] text-fg-muted leading-snug">{hint}</div>}
    </div>
  );
}

/** Proficiency bar: current vs required on a 1–5 scale. */
export function LevelBar({ current, required, max = 5 }: { current: number | null; required: number; max?: number }) {
  const pct = (v: number) => `${(v / max) * 100}%`;
  const short = current != null && current < required;
  return (
    <div className="relative h-2 w-full rounded-full bg-bg-elevated">
      {current != null && (
        <div className={cn("absolute inset-y-0 start-0 rounded-full", short ? "bg-warning" : "bg-success")} style={{ width: pct(current) }} />
      )}
      <div className="absolute -top-1 -bottom-1 w-0.5 bg-fg/60" style={{ insetInlineStart: pct(required) }} aria-hidden />
    </div>
  );
}
