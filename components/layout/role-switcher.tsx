"use client";

// Account card. Replaces the former client-side role switcher, which let any
// visitor grant themselves admin access. Shows the signed-in user and role,
// and offers language switching and sign-out.

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronsUpDown, Languages, LogOut, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useSession, useT } from "@/components/role-provider";

export function RoleSwitcher() {
  const session = useSession();
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  if (!session) return null;

  const post = async (url: string, body?: unknown) => {
    await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="w-full flex items-center gap-2.5 rounded-lg border border-bg-border bg-bg-elevated/50 px-2.5 py-2 text-start transition-colors hover:border-bg-border-strong hover:bg-bg-elevated focus-visible:outline-none data-[state=open]:border-accent/40"
        aria-label={t.common.signedInAs}
        data-testid="account-menu"
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-subtle text-accent">
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[12px] font-medium text-fg truncate">{session.displayName}</span>
          <span className="block text-[10px] text-fg-subtle truncate">{t.roles[session.role]}</span>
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
          <DropdownMenu.Item
            onSelect={async () => {
              await post("/api/locale", { locale: locale === "ar" ? "en" : "ar" });
              router.refresh();
            }}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] text-fg cursor-pointer outline-none hover:bg-bg-surface"
          >
            <Languages className="h-3.5 w-3.5 text-fg-subtle" strokeWidth={2} />
            {t.common.language}
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={async () => {
              await post("/api/auth/logout");
              router.push("/login");
              router.refresh();
            }}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] text-fg cursor-pointer outline-none hover:bg-bg-surface"
          >
            <LogOut className="h-3.5 w-3.5 text-fg-subtle" strokeWidth={2} />
            {t.common.signOut}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
