// Role model + navigation config: single source of truth shared by the
// sidebar and per-route access checks. Labels are dictionary keys (nav.*).
// Server-side permissions live in server/rbac.ts; navigation only hides what a
// role cannot use, it is not the security boundary.

import {
  LayoutDashboard,
  Sparkles,
  ClipboardList,
  Users,
  LayoutGrid,
  GitBranch,
  GraduationCap,
  Compass,
  FileBarChart,
  Settings,
  LifeBuoy,
  Target,
  Contact,
  ScrollText,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import type { Dictionary } from "@/lib/i18n";

export type Role = "admin" | "hrbp" | "manager" | "employee";

export const ROLES: Role[] = ["admin", "hrbp", "manager", "employee"];

export type NavLabel = keyof Dictionary["nav"];

export type NavItem = {
  href: string;
  label: NavLabel;
  icon: LucideIcon;
  roles: Role[];
  kbd?: string;
};

const ALL: Role[] = ["admin", "hrbp", "manager", "employee"];

export const navSections: { title: NavLabel; items: NavItem[] }[] = [
  {
    title: "workspace",
    items: [
      { href: "/dashboard", label: "dashboard", icon: LayoutDashboard, roles: ALL, kbd: "G" },
      { href: "/people", label: "people", icon: Contact, roles: ALL, kbd: "E" },
      { href: "/assistant", label: "assistant", icon: Sparkles, roles: ALL, kbd: "A" },
    ],
  },
  {
    title: "performance",
    items: [{ href: "/performance", label: "performanceManagement", icon: Target, roles: ALL, kbd: "M" }],
  },
  {
    title: "talent",
    items: [
      { href: "/talent", label: "talentManagement", icon: Users, roles: ["admin", "hrbp", "manager"], kbd: "T" },
      { href: "/talent-review", label: "talentReview", icon: LayoutGrid, roles: ["admin", "hrbp", "manager"], kbd: "R" },
      { href: "/succession", label: "succession", icon: GitBranch, roles: ["admin", "hrbp"], kbd: "S" },
    ],
  },
  {
    title: "learning",
    items: [
      { href: "/learning", label: "learningDashboard", icon: GraduationCap, roles: ALL, kbd: "H" },
      { href: "/lna", label: "lna", icon: ClipboardList, roles: ["admin", "hrbp", "manager"], kbd: "L" },
      { href: "/development", label: "development", icon: Compass, roles: ALL, kbd: "D" },
    ],
  },
  {
    title: "insights",
    items: [
      { href: "/reports", label: "reports", icon: FileBarChart, roles: ["admin", "hrbp", "manager"], kbd: "P" },
      { href: "/audit", label: "audit", icon: ScrollText, roles: ["admin", "hrbp"], kbd: "U" },
    ],
  },
];

export const secondaryNav: NavItem[] = [
  { href: "/admin", label: "settings", icon: Settings, roles: ["admin", "hrbp"] },
  { href: "/account", label: "myAccount", icon: UserCog, roles: ALL },
  { href: "#support", label: "support", icon: LifeBuoy, roles: ALL },
];

/** Flat list of every routed nav item, used for access checks. */
export const allNavItems: NavItem[] = [...navSections.flatMap((s) => s.items), ...secondaryNav.filter((i) => i.href.startsWith("/"))];

export function canAccess(role: Role, href: string): boolean {
  const item = allNavItems.find((i) => href === i.href || href.startsWith(i.href + "/"));
  if (!item) return true; // unguarded routes are open
  return item.roles.includes(role);
}
