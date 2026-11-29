import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { TokenPasswordForm } from "@/components/auth/password-form";
import { fmt, getDictionary } from "@/lib/i18n";
import { getDb } from "@/db/client";
import { getLocale } from "@/server/web";
import { describeToken } from "@/server/services/users";

export default async function ResetPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const t = getDictionary(await getLocale());
  const info = await describeToken(getDb(), params.token);
  const valid = info?.kind === "password_reset";
  return (
    <AuthCard
      title={t.auth.resetTitle}
      subtitle={valid ? fmt(t.auth.resetBody, { email: info!.email }) : undefined}
      footer={<Link href="/login" className="hover:text-fg">{t.auth.backToLogin}</Link>}
    >
      {valid ? <TokenPasswordForm token={params.token} submitLabel={t.auth.setPassword} /> : <p className="text-[13px] text-danger-fg">{t.auth.invalidLink}</p>}
    </AuthCard>
  );
}
