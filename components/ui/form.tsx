"use client";

// Form primitives and the API mutation hook used by every workflow screen.
// Styled with the existing TALYX tokens (bg-*, fg-*, accent).

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, type ButtonProps } from "./button";
import { useT } from "@/components/role-provider";

export type ApiError = { error: string; message: string; issues?: Record<string, string[]> };

/** POST/PATCH to /api/v1 and refresh server components on success. */
export function useApi() {
  const router = useRouter();
  const t = useT();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);

  const call = React.useCallback(
    async <T = unknown,>(method: "POST" | "PATCH" | "GET", path: string, body?: unknown): Promise<T | null> => {
      setPending(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/${path}`, {
          method,
          headers: { "content-type": "application/json" },
          body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setError(data ?? { error: "error", message: t.common.error });
          return null;
        }
        if (method !== "GET") router.refresh();
        return data as T;
      } catch {
        setError({ error: "network", message: t.common.error });
        return null;
      } finally {
        setPending(false);
      }
    },
    [router, t]
  );
  return { call, pending, error, setError };
}

export function ErrorBox({ error }: { error: ApiError | null }) {
  if (!error) return null;
  const issues = error.issues ? Object.entries(error.issues).flatMap(([k, v]) => v.map((m) => `${k}: ${m}`)) : [];
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-subtle px-3 py-2 text-[12px] text-danger-fg">
      <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" strokeWidth={2} />
      <div>
        <div>{error.message}</div>
        {issues.length > 0 && (
          <ul className="mt-1 list-disc ps-4">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, className }: { label: string; children: React.ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="block text-[11px] font-medium text-fg-muted mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-fg-subtle mt-1">{hint}</span>}
    </label>
  );
}

const control =
  "w-full rounded-lg border border-bg-border bg-bg px-3 py-2 text-[13px] text-fg placeholder:text-fg-dim focus:outline-none focus:border-accent/50 focus:ring-2 focus:ring-accent/15 disabled:opacity-60";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(control, className)} {...props} />
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} rows={3} className={cn(control, "resize-y", className)} {...props} />
);
Textarea.displayName = "Textarea";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => <select ref={ref} className={cn(control, "pe-8", className)} {...props} />
);
Select.displayName = "Select";

export function SubmitButton({ pending, children, ...props }: ButtonProps & { pending?: boolean }) {
  const t = useT();
  return (
    <Button type="submit" variant="primary" size="sm" disabled={pending || props.disabled} {...props}>
      {pending ? t.common.saving : children}
    </Button>
  );
}

/** Collapsible inline form panel used for "Add …" actions. */
export function Disclosure({ label, children, variant = "outline" }: { label: string; children: (close: () => void) => React.ReactNode; variant?: ButtonProps["variant"] }) {
  const [open, setOpen] = React.useState(false);
  if (!open) {
    return (
      <Button type="button" size="sm" variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return <div className="w-full rounded-xl border border-bg-border bg-bg-elevated/40 p-4">{children(() => setOpen(false))}</div>;
}

/** Read a form into a plain object; numeric fields listed in `numbers` are converted. */
export function formValues(form: HTMLFormElement, numbers: string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  new FormData(form).forEach((v, k) => {
    const s = String(v);
    if (s === "") return;
    out[k] = numbers.includes(k) ? Number(s) : s;
  });
  return out;
}
