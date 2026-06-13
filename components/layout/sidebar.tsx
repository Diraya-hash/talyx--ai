"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Sparkles, Search } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { navSections, secondaryNav } from "@/lib/roles";
import { useRole } from "@/components/role-provider";
import { RoleSwitcher } from "@/components/layout/role-switcher";

export function Sidebar() {
  const pathname = usePathname();
  const { role } = useRole();

  const sections = navSections
    .map((s) => ({ ...s, items: s.items.filter((i) => i.roles.includes(role)) }))
    .filter((s) => s.items.length > 0);

  const secondary = secondaryNav.filter((i) => i.roles.includes(role));

  return (
    <aside className="no-print hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col border-r border-bg-border bg-bg-surface/40 backdrop-blur-xl z-30">
      {/* Brand */}
      <div className="px-4 pt-5 pb-4 border-b border-bg-border">
        <Link href="/dashboard" className="group flex items-center gap-2.5">
          <div className="relative">
            <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-accent to-accent-secondary flex items-center justify-center shadow-glow">
              <span className="text-[13px] font-bold text-white tracking-tight">T</span>
            </div>
            <div className="absolute -top-0.5 -right-0.5 h-1.5 w-1.5 rounded-full bg-emerald-400 ring-2 ring-bg-surface" />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-tight text-fg">
              TALYX <span className="text-fg-subtle font-normal">AI</span>
            </div>
            <div className="text-[10px] text-fg-subtle tracking-wide">
              Talent Intelligence
            </div>
          </div>
        </Link>
      </div>

      {/* Search */}
      <div className="px-3 pt-3 pb-2">
        <button className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-bg-border bg-bg-elevated/50 text-xs text-fg-subtle hover:border-bg-border-strong hover:text-fg-muted transition-colors">
          <Search className="h-3.5 w-3.5" strokeWidth={2} />
          <span>Search…</span>
          <kbd className="ml-auto text-[10px] font-mono px-1 py-0.5 rounded bg-bg-elevated border border-bg-border">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Primary nav (grouped, role-filtered) */}
      <nav className="flex-1 px-3 py-2 overflow-y-auto">
        {sections.map((section) => (
          <div key={section.title} className="mb-4">
            <div className="px-2 mb-1.5 text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
              {section.title}
            </div>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active =
                  pathname === item.href || pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "group relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-all",
                        active
                          ? "bg-bg-elevated text-fg"
                          : "text-fg-muted hover:bg-bg-elevated/60 hover:text-fg"
                      )}
                    >
                      {active && (
                        <motion.div
                          layoutId="sidebar-active"
                          className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent"
                          transition={{ type: "spring", stiffness: 400, damping: 32 }}
                        />
                      )}
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          active
                            ? "text-accent"
                            : "text-fg-subtle group-hover:text-fg-muted"
                        )}
                        strokeWidth={1.75}
                      />
                      <span className="font-medium tracking-tight">{item.label}</span>
                      {item.kbd && (
                        <kbd className="ml-auto text-[10px] font-mono text-fg-subtle opacity-0 group-hover:opacity-100 transition-opacity">
                          {item.kbd}
                        </kbd>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}

        {secondary.length > 0 && (
          <div className="mb-2">
            <div className="px-2 mb-1.5 text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold">
              Account
            </div>
            <ul className="space-y-0.5">
              {secondary.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.label}>
                    <Link
                      href={item.href}
                      className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] text-fg-muted hover:bg-bg-elevated/60 hover:text-fg transition-colors"
                    >
                      <Icon className="h-4 w-4 text-fg-subtle" strokeWidth={1.75} />
                      <span className="font-medium tracking-tight">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </nav>

      {/* Role switcher */}
      <div className="px-3 pb-2">
        <RoleSwitcher />
      </div>

      {/* AI Assistant tease */}
      <Link
        href="/assistant"
        className="m-3 mt-1 p-3 rounded-lg border border-accent/20 bg-gradient-to-br from-accent-subtle to-bg-surface relative overflow-hidden block group"
      >
        <div className="absolute inset-0 bg-grid opacity-30 pointer-events-none" />
        <div className="relative">
          <div className="flex items-center gap-1.5 mb-1.5">
            <Sparkles className="h-3 w-3 text-accent" strokeWidth={2} />
            <span className="text-[10px] uppercase tracking-[0.12em] text-accent-fg font-semibold">
              AI Insights
            </span>
            <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent animate-pulse-soft" />
          </div>
          <p className="text-xs text-fg leading-snug mb-2">
            3 high-potentials at retention risk this quarter
          </p>
          <span className="text-[11px] font-medium text-accent-fg group-hover:text-accent transition-colors">
            Ask the assistant →
          </span>
        </div>
      </Link>
    </aside>
  );
}
