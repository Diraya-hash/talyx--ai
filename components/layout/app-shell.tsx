"use client";

import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { useRole, useT } from "@/components/role-provider";
import { canAccess } from "@/lib/roles";
import { fmt } from "@/lib/i18n";
import { SampleDataBanner } from "@/components/ui/status";

export function AppShell({
  title,
  subtitle,
  breadcrumb,
  sampleData,
  children,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  /** Marks pages that still render illustrative data rather than TALYX records. */
  sampleData?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { role, ready } = useRole();
  const t = useT();
  const allowed = !ready || canAccess(role, pathname);

  return (
    <div className="min-h-screen bg-bg">
      <Sidebar />
      <div className="lg:ps-60 print-reset-pad">
        <Topbar title={title} subtitle={subtitle} breadcrumb={breadcrumb} />
        <main className="px-6 lg:px-8 py-6 lg:py-8 max-w-[1500px] mx-auto">
          {allowed ? (
            <>
              {sampleData && <SampleDataBanner title={t.common.sampleDataTitle} body={t.common.sampleDataBody} />}
              {children}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-bg-border bg-bg-surface text-fg-subtle mb-4">
                <Lock className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-fg">{t.common.restrictedTitle}</h2>
              <p className="mt-2 text-sm text-fg-muted max-w-sm">{fmt(t.common.restrictedBody, { role: t.roles[role] })}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
