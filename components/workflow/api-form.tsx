"use client";

// Declarative form bound to an /api/v1 endpoint. Used for every create /
// update workflow so validation errors and pending states behave the same way.

import * as React from "react";
import { ErrorBox, Field, Input, Select, SubmitButton, Textarea, useApi } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/role-provider";
import { cn } from "@/lib/utils";

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "textarea" | "number" | "date" | "select" | "email";
  options?: { value: string; label: string }[];
  required?: boolean;
  defaultValue?: string | number;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  /** Span both columns in the two-column layout. */
  wide?: boolean;
};

export function ApiForm({
  path,
  method = "POST",
  fields,
  submitLabel,
  extra,
  numberList = [],
  nest = [],
  onDone,
  onCancel,
  columns = 2,
}: {
  path: string;
  method?: "POST" | "PATCH";
  fields: FieldSpec[];
  submitLabel: string;
  /** Static values merged into the body. */
  extra?: Record<string, unknown>;
  /** Fields whose comma/space separated value becomes a number array. */
  numberList?: string[];
  /** Move fields named `<prefix><key>` into `body[into][key]` (serializable, unlike a callback). */
  nest?: { prefix: string; into: string }[];
  onDone?: () => void;
  onCancel?: () => void;
  columns?: 1 | 2;
}) {
  const t = useT();
  const { call, pending, error } = useApi();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const values: Record<string, unknown> = { ...extra };
    for (const f of fields) {
      const raw = fd.get(f.name);
      if (raw == null || raw === "") continue;
      values[f.name] = f.type === "number" ? Number(raw) : String(raw);
    }
    for (const k of numberList) {
      values[k] = String(values[k] ?? "").split(/[,\s]+/).filter(Boolean).map(Number);
    }
    for (const { prefix, into } of nest) {
      const group: Record<string, unknown> = {};
      for (const k of Object.keys(values)) {
        if (!k.startsWith(prefix)) continue;
        group[k.slice(prefix.length)] = values[k];
        delete values[k];
      }
      values[into] = group;
    }
    const ok = await call(method, path, values);
    if (ok) {
      form.reset();
      onDone?.();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className={cn("grid gap-3", columns === 2 && "sm:grid-cols-2")}>
        {fields.map((f) => (
          <Field key={f.name} label={f.label} hint={f.hint} className={cn((f.wide || f.type === "textarea") && "sm:col-span-2")}>
            {f.type === "textarea" ? (
              <Textarea name={f.name} required={f.required} defaultValue={f.defaultValue} />
            ) : f.type === "select" ? (
              <Select name={f.name} required={f.required} defaultValue={f.defaultValue ?? ""}>
                {!f.required && <option value="">{t.common.select}</option>}
                {f.required && f.defaultValue == null && (
                  <option value="" disabled>
                    {t.common.select}
                  </option>
                )}
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                name={f.name}
                type={f.type ?? "text"}
                required={f.required}
                defaultValue={f.defaultValue}
                min={f.min}
                max={f.max}
                step={f.step ?? (f.type === "number" ? "any" : undefined)}
              />
            )}
          </Field>
        ))}
      </div>
      <ErrorBox error={error} />
      <div className="flex items-center gap-2">
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

/** "Add …" button that expands into an ApiForm. */
export function ApiFormDisclosure(props: React.ComponentProps<typeof ApiForm> & { trigger: string; variant?: "outline" | "primary" | "secondary" | "ghost" }) {
  const [open, setOpen] = React.useState(false);
  const { trigger, variant = "outline", ...form } = props;
  if (!open) {
    return (
      <Button type="button" size="sm" variant={variant} onClick={() => setOpen(true)}>
        {trigger}
      </Button>
    );
  }
  return (
    <div className="w-full rounded-xl border border-bg-border bg-bg-elevated/40 p-4">
      <ApiForm {...form} onDone={() => setOpen(false)} onCancel={() => setOpen(false)} />
    </div>
  );
}
