import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotForm } from "@/components/auth/password-form";
import { getDictionary } from "@/lib/i18n";
import { getLocale } from "@/server/web";

export default async function ForgotPage() {
  const t = getDictionary(await getLocale());
  return (
    <AuthCard title={t.auth.forgotTitle} subtitle={t.auth.forgotBody} footer={<Link href="/login" className="hover:text-fg">{t.auth.backToLogin}</Link>}>
      <ForgotForm />
    </AuthCard>
  );
}
