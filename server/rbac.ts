// Role-based access control plus relationship scoping.
//
// Two layers:
// 1. `can(ctx, permission)`: what a role may do at all.
// 2. `assertEmployeeAccess(...)`: whose records. Admins and HRBPs see the
//    whole organization; managers see themselves and their reporting line
//    (direct and indirect); employees see only themselves.

import { and, eq, sql } from "drizzle-orm";
import { employees } from "@/db/schema";
import type { Executor } from "@/db/client";
import type { Role } from "@/lib/roles";
import type { Ctx } from "./context";
import { forbidden, notFound } from "./errors";

export const PERMISSIONS = {
  "org.configure": ["admin"],
  "org.view": ["admin", "hrbp", "manager", "employee"],
  "audit.view": ["admin", "hrbp"],

  "cycle.manage": ["admin", "hrbp"],
  "goal.manage_org": ["admin", "hrbp"],
  "goal.manage_department": ["admin", "hrbp", "manager"],
  "goal.manage_individual": ["admin", "hrbp", "manager", "employee"],
  "kpi.record": ["admin", "hrbp", "manager", "employee"],
  "review.self": ["admin", "hrbp", "manager", "employee"],
  "review.manager": ["admin", "hrbp", "manager"],
  "review.calibrate": ["admin", "hrbp"],
  "review.view_team": ["admin", "hrbp", "manager"],
  "feedback.give": ["admin", "hrbp", "manager", "employee"],
  "pip.manage": ["admin", "hrbp", "manager"],

  "lna.manage": ["admin", "hrbp", "manager"],
  "lna.manage_org": ["admin", "hrbp"],
  "lna.approve": ["admin", "hrbp"],

  "talent.view": ["admin", "hrbp", "manager"],
  "talent.assess": ["admin", "hrbp", "manager"],
  "talent.decide": ["admin", "hrbp"],
  "pool.manage": ["admin", "hrbp"],
  "pool.nominate": ["admin", "hrbp", "manager"],

  "succession.view": ["admin", "hrbp"],
  "succession.manage": ["admin", "hrbp"],
  "succession.decide": ["admin", "hrbp"],

  "idp.manage": ["admin", "hrbp", "manager", "employee"],
  "idp.approve": ["admin", "hrbp", "manager"],

  "insights.view": ["admin", "hrbp", "manager", "employee"],

  "learning.view": ["admin", "hrbp", "manager", "employee"],
  "learning.manage": ["admin", "hrbp"],
  "learning.enroll": ["admin", "hrbp", "manager", "employee"],
  "learning.analytics": ["admin", "hrbp", "manager"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(ctx: Pick<Ctx, "role">, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(ctx.role);
}

export function requirePermission(ctx: Ctx, permission: Permission): void {
  if (!can(ctx, permission)) throw forbidden();
}

export function isOrgWide(ctx: Pick<Ctx, "role">): boolean {
  return ctx.role === "admin" || ctx.role === "hrbp";
}

/** Ids of everyone in the caller's reporting line (direct and indirect), excluding the caller. */
export async function reportingLineIds(db: Executor, ctx: Ctx): Promise<string[]> {
  if (!ctx.employeeId) return [];
  const rows = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE line AS (
      SELECT id FROM employees WHERE manager_id = ${ctx.employeeId} AND org_id = ${ctx.orgId}
      UNION
      SELECT e.id FROM employees e JOIN line l ON e.manager_id = l.id WHERE e.org_id = ${ctx.orgId}
    )
    SELECT id FROM line
  `);
  return rows.map((r) => r.id);
}

/** Ids of employees the caller may see, or "all" for org-wide roles. */
export async function visibleEmployeeIds(db: Executor, ctx: Ctx): Promise<string[] | "all"> {
  if (isOrgWide(ctx)) return "all";
  const self = ctx.employeeId ? [ctx.employeeId] : [];
  if (ctx.role === "manager") return [...self, ...(await reportingLineIds(db, ctx))];
  return self;
}

/**
 * Assert the caller may act on a given employee's records.
 * `allowSelf: false` blocks acting on one's own record (e.g. rating yourself
 * as a manager, assessing your own potential).
 */
export async function assertEmployeeAccess(
  db: Executor,
  ctx: Ctx,
  employeeId: string,
  opts: { allowSelf?: boolean } = {}
): Promise<void> {
  const { allowSelf = true } = opts;
  if (employeeId === ctx.employeeId) {
    if (allowSelf) return;
    throw forbidden("You cannot perform this action on your own record.");
  }
  // Membership first: an employee of another organization is indistinguishable
  // from one that does not exist, for every role (including org-wide roles).
  const [inOrg] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.id, employeeId), eq(employees.orgId, ctx.orgId)))
    .limit(1);
  if (!inOrg) throw notFound("Employee");
  if (isOrgWide(ctx)) return;
  if (ctx.role === "manager") {
    const line = await reportingLineIds(db, ctx);
    if (line.includes(employeeId)) return;
  }
  throw forbidden("This employee is outside your reporting line.");
}

/** Separation of duties: the person who proposed a decision cannot approve it. */
export function assertNotSelfApproval(ctx: Ctx, proposerUserId: string | null): void {
  if (proposerUserId && proposerUserId === ctx.userId) {
    throw forbidden("A decision must be approved by someone other than the person who proposed it.");
  }
}
