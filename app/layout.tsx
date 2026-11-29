import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { RoleProvider } from "@/components/role-provider";
import { getDictionary } from "@/lib/i18n";
import { getCtx, getLocale } from "@/server/web";

export const metadata: Metadata = {
  title: "TALYX — Talent. Performance. Development.",
  description: "Integrated talent intelligence and performance management.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCtx();
  const locale = ctx?.locale ?? await getLocale();
  const t = getDictionary(locale);
  return (
    <html lang={locale} dir={t.dir} suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <RoleProvider
            locale={locale}
            dictionary={t}
            session={ctx ? { role: ctx.role, displayName: ctx.displayName, employeeId: ctx.employeeId, locale } : null}
          >
            {children}
          </RoleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
