import { redirect } from "next/navigation";
import { getCtx, getLocale } from "@/server/web";
import { getDictionary } from "@/lib/i18n";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await getCtx()) redirect("/dashboard");
  const t = getDictionary(await getLocale());
  return (
    <main className="min-h-screen flex items-center justify-center px-4 bg-bg">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-8">
          <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-accent to-accent-secondary flex items-center justify-center shadow-glow">
            <span className="text-[15px] font-bold text-white tracking-tight">T</span>
          </div>
          <div className="leading-tight">
            <div className="text-[16px] font-semibold tracking-tight text-fg">TALYX</div>
            <div className="text-[11px] text-fg-subtle">{t.login.subtitle}</div>
          </div>
        </div>
        <div className="rounded-xl border border-bg-border bg-bg-surface p-6 shadow-card">
          <h1 className="text-[15px] font-semibold tracking-tight text-fg mb-5">{t.login.title}</h1>
          <LoginForm />
        </div>
        {process.env.NODE_ENV !== "production" || process.env.TALYX_DEMO === "1" ? (
          <p className="mt-4 text-[11px] text-fg-subtle leading-relaxed">
            <span className="font-semibold text-fg-muted">{t.login.demoTitle}.</span> {t.login.demoBody}
          </p>
        ) : null}
      </div>
    </main>
  );
}
