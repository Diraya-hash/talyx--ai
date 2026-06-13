"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronsUpDown, ShieldCheck } from "lucide-react";
import { useRole } from "@/components/role-provider";
import { ROLES, roleConfig, type Role } from "@/lib/roles";
import { cn } from "@/lib/utils";

export function RoleSwitcher() {
  const { role, setRole, ready } = useRole();
  const current = roleConfig[role];

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="w-full flex items-center gap-2.5 rounded-lg border border-bg-border bg-bg-elevated/50 px-2.5 py-2 text-left transition-colors hover:border-bg-border-strong hover:bg-bg-elevated focus-visible:outline-none data-[state=open]:border-accent/40"
        aria-label="Switch role"
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-subtle text-accent">
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
            Viewing as
          </span>
          <span className="block text-[12px] font-medium text-fg truncate">
            {ready ? current.short : "—"}
          </span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 text-fg-subtle shrink-0" strokeWidth={2} />
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          className="z-50 w-[228px] rounded-lg border border-bg-border bg-bg-elevated p-1 shadow-elevated animate-fade-in"
        >
          <div className="px-2 py-1.5 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
            Switch role
          </div>
          {ROLES.map((r: Role) => {
            const cfg = roleConfig[r];
            const active = r === role;
            return (
              <DropdownMenu.Item
                key={r}
                onSelect={() => setRole(r)}
                className={cn(
                  "flex items-start gap-2 rounded-md px-2 py-1.5 cursor-pointer outline-none transition-colors",
                  active ? "bg-accent-subtle" : "hover:bg-bg-surface"
                )}
              >
                <span className="mt-0.5 h-3.5 w-3.5 shrink-0">
                  {active && <Check className="h-3.5 w-3.5 text-accent" strokeWidth={2.5} />}
                </span>
                <span className="min-w-0">
                  <span className={cn("block text-[12px] font-medium", active ? "text-accent-fg" : "text-fg")}>
                    {cfg.label}
                  </span>
                  <span className="block text-[11px] text-fg-subtle leading-snug">
                    {cfg.description}
                  </span>
                </span>
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
