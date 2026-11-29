"use client";

// Runs an action that returns a single-use link ({ path, expiresAt }) and shows
// it with a copy button. Used for invitations and admin-issued password resets.

import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { ErrorBox, useApi } from "@/components/ui/form";
import { useLocale, useT } from "@/components/role-provider";
import { ApiForm, type FieldSpec } from "./api-form";
import { fmt, formatDate } from "@/lib/i18n";

type LinkResult = { path: string; expiresAt: string };

function LinkBox({ result }: { result: LinkResult }) {
  const t = useT();
  const locale = useLocale();
  const url = typeof window === "undefined" ? result.path : `${window.location.origin}${result.path}`;
  return (
    <div className="mt-2 rounded-lg border border-accent/30 bg-accent-subtle p-3 text-[12px]" data-testid="generated-link">
      <p className="text-fg">{t.admin.linkReady}</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded bg-bg px-2 py-1 font-mono text-[11px] text-fg" dir="ltr">
          {url}
        </code>
        <Button type="button" size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(url)}>
          {t.admin.copy}
        </Button>
      </div>
      <p className="mt-1 text-[11px] text-fg-subtle">{fmt(t.admin.expires, { date: formatDate(locale, result.expiresAt) })}</p>
    </div>
  );
}

/** Button that POSTs and reveals the returned link. */
export function LinkButton({ path, label, variant = "ghost" }: { path: string; label: string; variant?: ButtonProps["variant"] }) {
  const { call, pending, error } = useApi();
  const [result, setResult] = React.useState<LinkResult | null>(null);
  return (
    <div>
      <Button type="button" size="sm" variant={variant} disabled={pending} onClick={async () => setResult(await call<LinkResult>("POST", path))}>
        {label}
      </Button>
      <ErrorBox error={error} />
      {result && <LinkBox result={result} />}
    </div>
  );
}

/** Form (e.g. invite) whose response is a link. */
export function LinkForm({ trigger, path, fields, submitLabel }: { trigger: string; path: string; fields: FieldSpec[]; submitLabel: string }) {
  const [open, setOpen] = React.useState(false);
  const [result, setResult] = React.useState<LinkResult | null>(null);
  if (!open) {
    return (
      <Button type="button" size="sm" variant="primary" onClick={() => setOpen(true)}>
        {trigger}
      </Button>
    );
  }
  return (
    <div className="w-full rounded-xl border border-bg-border bg-bg-elevated/40 p-4">
      <ApiForm path={path} fields={fields} submitLabel={submitLabel} onResult={(r) => setResult(r as LinkResult)} onCancel={() => setOpen(false)} />
      {result && <LinkBox result={result} />}
    </div>
  );
}
