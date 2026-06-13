"use client";

import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { useRole } from "@/components/role-provider";
import { canAccess, roleConfig } from "@/lib/roles";

export function AppShell({
  title,
  subtitle,
  breadcrumb,
  children,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { role, ready } = useRole();
  const allowed = !ready || canAccess(role, pathname);

  return (
    <div className="min-h-screen bg-bg">
      <Sidebar />
      <div className="lg:pl-60 print-reset-pad">
        <Topbar title={title} subtitle={subtitle} breadcrumb={breadcrumb} />
        <main className="px-6 lg:px-8 py-6 lg:py-8 max-w-[1500px] mx-auto">
          {allowed ? (
            children
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-bg-border bg-bg-surface text-fg-subtle mb-4">
                <Lock className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-fg">
                Restricted module
              </h2>
              <p className="mt-2 text-sm text-fg-muted max-w-sm">
                The <span className="text-fg font-medium">{roleConfig[role].label}</span> role
                doesn&apos;t have access to this area. Switch roles from the sidebar to continue.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
