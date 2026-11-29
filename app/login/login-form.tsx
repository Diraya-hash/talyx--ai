"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useT } from "@/components/role-provider";
import { ErrorBox, Field, Input, SubmitButton, type ApiError } from "@/components/ui/form";

export function LoginForm() {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
    });
    setPending(false);
    if (!res.ok) {
      setError({ error: "invalid_credentials", message: res.status === 429 ? t.auth.locked : t.login.invalid });
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label={t.login.email}>
        <Input name="email" type="email" autoComplete="username" required dir="ltr" />
      </Field>
      <Field label={t.login.password}>
        <Input name="password" type="password" autoComplete="current-password" required dir="ltr" />
      </Field>
      <ErrorBox error={error} />
      <SubmitButton pending={pending} className="w-full">
        {t.login.submit}
      </SubmitButton>
      <div className="text-center">
        <Link href="/forgot" className="text-[12px] text-fg-muted hover:text-fg">
          {t.auth.forgot}
        </Link>
      </div>
    </form>
  );
}
