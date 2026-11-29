"use client";

import { Bell, ChevronDown, Sparkles } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { useSession, useT } from "@/components/role-provider";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export function Topbar({
  title,
  subtitle,
  breadcrumb,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
}) {
  const session = useSession();
  const t = useT();
  const name = session?.displayName ?? "";
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <header className="no-print sticky top-0 z-20 border-b border-bg-border bg-bg/80 backdrop-blur-xl">
      <div className="flex items-center gap-4 px-6 lg:px-8 h-14">
        <div className="min-w-0 flex-1">
          {breadcrumb && (
            <div className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-0.5">
              {breadcrumb}
            </div>
          )}
          <div className="flex items-center gap-2">
            <h1 className="text-[14px] font-semibold tracking-tight text-fg truncate">
              {title}
            </h1>
            {subtitle && (
              <>
                <span className="text-fg-dim">·</span>
                <span className="text-[13px] text-fg-muted truncate">{subtitle}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" className="hidden md:inline-flex gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-accent" strokeWidth={2} />
            Ask AI
            <kbd className="ms-1 text-[9px] font-mono px-1 py-0.5 rounded bg-bg border border-bg-border">
              ⌘J
            </kbd>
          </Button>

          <ThemeToggle />

          <button className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-bg-border text-fg-muted hover:bg-bg-surface hover:text-fg transition-colors">
            <Bell className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="absolute top-1.5 end-1.5 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-bg" />
          </button>

          <button className="flex items-center gap-2 ps-1.5 pe-2 py-1 rounded-md hover:bg-bg-surface transition-colors">
            <Avatar initials={initials} gradient="from-teal-600 to-emerald-500" size="sm" />
            <div className="hidden sm:block text-start leading-tight">
              <div className="text-[12px] font-medium text-fg tracking-tight">
                {name.split(" ")[0]}
              </div>
              <div className="text-[10px] text-fg-subtle">
                {session ? t.roles[session.role] : ""}
              </div>
            </div>
            <ChevronDown
              className="h-3 w-3 text-fg-subtle"
              strokeWidth={2}
            />
          </button>
        </div>
      </div>
    </header>
  );
}
