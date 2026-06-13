// Role model + navigation config — single source of truth shared by the
// sidebar, role switcher, and per-route access checks.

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
  type LucideIcon,
} from "lucide-react";

export type Role = "admin" | "hrbp" | "manager" | "employee";

export const ROLES: Role[] = ["admin", "hrbp", "manager", "employee"];

export const roleConfig: Record<
  Role,
  { label: string; short: string; description: string }
> = {
  admin: {
    label: "Administrator",
    short: "Admin",
    description: "Full platform access, configuration & user management",
  },
  hrbp: {
    label: "HR Business Partner",
    short: "HRBP",
    description: "Org-wide talent, learning & succession",
  },
  manager: {
    label: "People Manager",
    short: "Manager",
    description: "Team talent reviews, development & learning",
  },
  employee: {
    label: "Employee",
    short: "Employee",
    description: "Personal growth, learning & development",
  },
};

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  kbd?: string;
};

const ALL: Role[] = ["admin", "hrbp", "manager", "employee"];

export const navSections: { title: string; items: NavItem[] }[] = [
  {
    title: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL, kbd: "G" },
      { href: "/assistant", label: "AI Assistant", icon: Sparkles, roles: ALL, kbd: "A" },
    ],
  },
  {
    title: "Talent",
    items: [
      { href: "/talent", label: "Talent Management", icon: Users, roles: ["admin", "hrbp", "manager"], kbd: "T" },
      { href: "/talent-review", label: "Talent Review", icon: LayoutGrid, roles: ["admin", "hrbp", "manager"], kbd: "R" },
      { href: "/succession", label: "Succession", icon: GitBranch, roles: ["admin", "hrbp"], kbd: "S" },
    ],
  },
  {
    title: "Learning",
    items: [
      { href: "/learning", label: "Learning Dashboard", icon: GraduationCap, roles: ALL, kbd: "H" },
      { href: "/lna", label: "Learning Needs", icon: ClipboardList, roles: ALL, kbd: "L" },
      { href: "/development", label: "Development", icon: Compass, roles: ALL, kbd: "D" },
    ],
  },
  {
    title: "Insights",
    items: [
      { href: "/reports", label: "Reports Center", icon: FileBarChart, roles: ["admin", "hrbp", "manager"], kbd: "P" },
    ],
  },
];

export const secondaryNav: NavItem[] = [
  { href: "#settings", label: "Settings", icon: Settings, roles: ["admin"] },
  { href: "#support", label: "Support", icon: LifeBuoy, roles: ALL },
];

/** Flat list of every routed nav item, used for access checks. */
export const allNavItems: NavItem[] = navSections.flatMap((s) => s.items);

export function canAccess(role: Role, href: string): boolean {
  const item = allNavItems.find((i) => i.href === href);
  if (!item) return true; // unguarded routes are open
  return item.roles.includes(role);
}
