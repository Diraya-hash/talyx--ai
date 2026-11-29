"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/role-provider";
import { ErrorBox, Field, Input, SubmitButton, type ApiError } from "@/components/ui/form";

/** Set a password from an invitation or reset token, then continue signed in. */
export function TokenPasswordForm({ token, submitLabel }: { token: string; submitLabel: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (fd.get("password") !== fd.get("confirm")) {
      setError({ error: "mismatch", message: t.auth.mismatch });
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch("/api/auth/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, password: fd.get("password") }),
    });
    setPending(false);
    if (!res.ok) {
      setError((await res.json().catch(() => null)) ?? { error: "error", message: t.common.error });
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label={t.account.newPassword} hint={t.account.passwordHint}>
        <Input name="password" type="password" autoComplete="new-password" required minLength={10} dir="ltr" />
      </Field>
      <Field label={t.auth.confirmPassword}>
        <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} dir="ltr" />
      </Field>
      <ErrorBox error={error} />
      <SubmitButton pending={pending} className="w-full">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

export function ForgotForm() {
  const t = useT();
  const [sent, setSent] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  if (sent) return <p className="text-[13px] text-fg" role="status">{t.auth.forgotSent}</p>;
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        await fetch("/api/auth/forgot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: new FormData(e.currentTarget).get("email") }),
        });
        setPending(false);
        setSent(true);
      }}
    >
      <Field label={t.login.email}>
        <Input name="email" type="email" required dir="ltr" autoComplete="username" />
      </Field>
      <SubmitButton pending={pending} className="w-full">
        {t.auth.send}
      </SubmitButton>
    </form>
  );
}
