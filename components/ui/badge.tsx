import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] transition-colors",
  {
    variants: {
      variant: {
        default: "border-bg-border bg-bg-surface text-fg-muted",
        accent: "border-accent/30 bg-accent-subtle text-accent-fg",
        success: "border-success/30 bg-success-subtle text-success-fg",
        warning: "border-warning/30 bg-warning-subtle text-warning-fg",
        danger: "border-danger/30 bg-danger-subtle text-danger-fg",
        info: "border-info/30 bg-info-subtle text-info-fg",
        outline: "border-bg-border-strong text-fg-muted bg-transparent",
        high: "border-danger/30 bg-danger-subtle text-danger-fg",
        medium: "border-warning/30 bg-warning-subtle text-warning-fg",
        low: "border-success/30 bg-success-subtle text-success-fg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
