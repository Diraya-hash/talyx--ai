// Priority 6: enterprise user management, account self-service and organization settings.

import { and, count, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { DB, Executor } from "@/db/client";
import { employees, memberships, organizations, sessions, userTokens, users } from "@/db/schema";
import { audit } from "../audit";
import { findToken, issueToken, openSession, recentSelfServiceResets, RESET_REQUESTS_PER_HOUR, rememberDevice, revokeAllTokens, type LoginMeta } from "../auth/session";
import { hashPassword, verifyPassword } from "../auth/password";
import type { Ctx } from "../context";
import { AppError, conflict, forbidden, notFound } from "../errors";
import { requirePermission } from "../rbac";
import { first } from "./shared";

const uuid = z.string().uuid();
const role = z.enum(["admin", "hrbp", "manager", "employee"]);

/** Placeholder hash for invited users: never verifies, so they cannot sign in until they set a password. */
export const UNUSABLE_PASSWORD = "!invited";

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(200)
  .refine((p) => /[A-Za-z]/.test(p) && /[0-9]/.test(p), "Use letters and numbers.");

// ---------- Administration ----------

export async function listUsers(db: Executor, ctx: Ctx) {
  requirePermission(ctx, "org.configure");
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      isActive: users.isActive,
      passwordSet: users.passwordHash,
      role: memberships.role,
      employeeId: memberships.employeeId,
      employeeName: employees.fullName,
      employeeNameAr: employees.fullNameAr,
      createdAt: users.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(employees, eq(employees.id, memberships.employeeId))
    .where(eq(memberships.orgId, ctx.orgId))
    .orderBy(users.displayName);
  const now = new Date();
  const live = await db
    .select({ userId: sessions.userId, n: count(), last: sessions.lastSeenAt })
    .from(sessions)
    .where(and(eq(sessions.orgId, ctx.orgId), gt(sessions.expiresAt, now)))
    .groupBy(sessions.userId, sessions.lastSeenAt);
  return rows.map(({ passwordSet, ...r }) => {
    const s = live.filter((x) => x.userId === r.userId);
    return {
      ...r,
      invitePending: passwordSet === UNUSABLE_PASSWORD,
      activeSessions: s.reduce((a, x) => a + x.n, 0),
      lastSeenAt: s.map((x) => x.last).sort((a, b) => b.getTime() - a.getTime())[0] ?? null,
    };
  });
}

async function loadMember(db: Executor, ctx: Ctx, userId: string) {
  return first(
    await db
      .select({ user: users, membership: memberships })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.userId, userId), eq(memberships.orgId, ctx.orgId))),
    "User"
  );
}

async function assertEmployeeFree(db: Executor, ctx: Ctx, employeeId: string, exceptUserId?: string) {
  first(await db.select({ id: employees.id }).from(employees).where(and(eq(employees.id, employeeId), eq(employees.orgId, ctx.orgId))), "Employee");
  const [taken] = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.orgId, ctx.orgId), eq(memberships.employeeId, employeeId)));
  if (taken && taken.userId !== exceptUserId) throw conflict("That employee is already linked to another account.");
}

async function activeAdminCount(db: Executor, orgId: string) {
  const [r] = await db
    .select({ n: count() })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, "admin"), eq(users.isActive, true)));
  return r?.n ?? 0;
}

export const inviteInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  displayName: z.string().trim().min(2).max(160),
  role,
  employeeId: uuid.optional().nullable(),
});

/**
 * Invite a user: creates the account (unable to sign in), the membership and a
 * 7-day single-use invitation token. The caller delivers the link; TALYX has no
 * email provider configured (see docs).
 */
export async function inviteUser(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = inviteInput.parse(raw);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
  if (existing) throw conflict("An account with this email already exists.");
  if (input.employeeId) await assertEmployeeFree(db, ctx, input.employeeId);
  return db.transaction(async (tx) => {
    const [u] = await tx.insert(users).values({ email: input.email, displayName: input.displayName, passwordHash: UNUSABLE_PASSWORD }).returning();
    await tx.insert(memberships).values({ userId: u.id, orgId: ctx.orgId, role: input.role, employeeId: input.employeeId ?? null });
    const { token, expiresAt } = await issueToken(tx, u.id, ctx.orgId, "invite", ctx.userId);
    await audit(tx, ctx, { action: "user.invite", entityType: "user", entityId: u.id, after: { email: u.email, role: input.role, employeeId: input.employeeId ?? null } });
    return { userId: u.id, path: `/invite/${token}`, expiresAt };
  });
}

/** Re-issue an invitation for an account that has not set a password yet. */
export async function resendInvite(db: DB, ctx: Ctx, userId: string) {
  requirePermission(ctx, "org.configure");
  const m = await loadMember(db, ctx, userId);
  if (m.user.passwordHash !== UNUSABLE_PASSWORD) throw conflict("This user has already accepted the invitation.");
  return db.transaction(async (tx) => {
    const { token, expiresAt } = await issueToken(tx, userId, ctx.orgId, "invite", ctx.userId);
    await audit(tx, ctx, { action: "user.invite.resend", entityType: "user", entityId: userId });
    return { path: `/invite/${token}`, expiresAt };
  });
}

export const memberUpdateInput = z.object({
  role: role.optional(),
  displayName: z.string().trim().min(2).max(160).optional(),
  employeeId: uuid.nullable().optional(),
});

export async function updateMember(db: DB, ctx: Ctx, userId: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = memberUpdateInput.parse(raw);
  const m = await loadMember(db, ctx, userId);
  if (input.role && userId === ctx.userId && input.role !== m.membership.role) throw forbidden("You cannot change your own role.");
  if (input.role && m.membership.role === "admin" && input.role !== "admin" && (await activeAdminCount(db, ctx.orgId)) <= 1) {
    throw conflict("The organization must keep at least one active administrator.");
  }
  if (input.employeeId) await assertEmployeeFree(db, ctx, input.employeeId, userId);
  return db.transaction(async (tx) => {
    if (input.role !== undefined || input.employeeId !== undefined) {
      await tx
        .update(memberships)
        .set({ ...(input.role ? { role: input.role } : {}), ...(input.employeeId !== undefined ? { employeeId: input.employeeId } : {}) })
        .where(eq(memberships.id, m.membership.id));
    }
    if (input.displayName) await tx.update(users).set({ displayName: input.displayName }).where(eq(users.id, userId));
    await audit(tx, ctx, {
      action: input.role && input.role !== m.membership.role ? "user.role.change" : "user.update",
      entityType: "user",
      entityId: userId,
      before: { role: m.membership.role, employeeId: m.membership.employeeId, displayName: m.user.displayName },
      after: input,
    });
    return { ok: true };
  });
}

/** Deactivation blocks sign-in immediately and ends every session. */
export async function setUserActive(db: DB, ctx: Ctx, userId: string, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const { active, reason } = z.object({ active: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse(raw);
  const m = await loadMember(db, ctx, userId);
  if (userId === ctx.userId) throw forbidden("You cannot deactivate your own account.");
  if (!active && m.membership.role === "admin" && (await activeAdminCount(db, ctx.orgId)) <= 1) {
    throw conflict("The organization must keep at least one active administrator.");
  }
  return db.transaction(async (tx) => {
    await tx.update(users).set({ isActive: active }).where(eq(users.id, userId));
    if (!active) await tx.delete(sessions).where(eq(sessions.userId, userId));
    await audit(tx, ctx, { action: active ? "user.activate" : "user.deactivate", entityType: "user", entityId: userId, before: { isActive: m.user.isActive }, after: { isActive: active }, reason });
    return { ok: true };
  });
}

/** Admin-issued password reset link (1 hour). */
export async function issuePasswordReset(db: DB, ctx: Ctx, userId: string) {
  requirePermission(ctx, "org.configure");
  const m = await loadMember(db, ctx, userId);
  if (!m.user.isActive) throw conflict("Reactivate the account first.");
  return db.transaction(async (tx) => {
    const { token, expiresAt } = await issueToken(tx, userId, ctx.orgId, "password_reset", ctx.userId);
    await audit(tx, ctx, { action: "user.password_reset.issue", entityType: "user", entityId: userId });
    return { path: `/reset/${token}`, expiresAt };
  });
}

export async function revokeUserSessions(db: DB, ctx: Ctx, userId: string) {
  requirePermission(ctx, "org.configure");
  await loadMember(db, ctx, userId);
  return db.transaction(async (tx) => {
    const removed = await tx.delete(sessions).where(and(eq(sessions.userId, userId), eq(sessions.orgId, ctx.orgId))).returning({ id: sessions.id });
    await audit(tx, ctx, { action: "user.sessions.revoke", entityType: "user", entityId: userId, after: { revoked: removed.length } });
    return { revoked: removed.length };
  });
}

// ---------- Public token flows (no session) ----------

/**
 * Self-service "forgot password". Always returns the same response so it
 * cannot be used to discover accounts. Returns the token only for delivery by
 * a mail transport; the HTTP layer never sends it to the requester.
 */
export async function requestPasswordReset(db: DB, rawEmail: string): Promise<{ deliver: { email: string; path: string } | null }> {
  const email = z.string().trim().toLowerCase().email().safeParse(rawEmail);
  if (!email.success) return { deliver: null };
  const [row] = await db
    .select({ id: users.id, isActive: users.isActive, orgId: memberships.orgId, hash: users.passwordHash })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .where(eq(users.email, email.data))
    .limit(1);
  if (!row || !row.isActive || row.hash === UNUSABLE_PASSWORD) return { deliver: null };
  // Anonymous requests never revoke links already issued (that would let anyone
  // cancel a link an administrator sent), and are capped per user per hour.
  if ((await recentSelfServiceResets(db, row.id)) >= RESET_REQUESTS_PER_HOUR) return { deliver: null };
  const { token } = await issueToken(db, row.id, row.orgId, "password_reset", null, { revokeExisting: false });
  return { deliver: { email: email.data, path: `/reset/${token}` } };
}

export async function describeToken(db: Executor, token: string) {
  const t = await findToken(db, token);
  if (!t) return null;
  const [u] = await db.select({ email: users.email, displayName: users.displayName }).from(users).where(eq(users.id, t.userId));
  return { kind: t.kind, email: u?.email ?? "", displayName: u?.displayName ?? "" };
}

/** Accept an invitation or complete a reset: sets the password, consumes the token, signs in. */
export async function completeToken(db: DB, raw: unknown, meta: LoginMeta = {}) {
  const input = z.object({ token: z.string().min(20).max(200), password: passwordSchema }).parse(raw);
  const t = await findToken(db, input.token);
  if (!t) throw new AppError(422, "token_invalid", "This link is invalid or has expired.");
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, t.userId));
    if (!u?.isActive) throw forbidden("This account is deactivated.");
    // Claim the token atomically: a concurrent second use finds it already spent.
    const claimed = await tx
      .update(userTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(userTokens.id, t.id), isNull(userTokens.usedAt)))
      .returning({ id: userTokens.id });
    if (!claimed.length) throw new AppError(422, "token_invalid", "This link is invalid or has expired.");
    await tx.update(users).set({ passwordHash }).where(eq(users.id, t.userId));
    // The password is now set: every other outstanding invite / reset link is void.
    await revokeAllTokens(tx, t.userId);
    // A reset signs out every other device.
    await tx.delete(sessions).where(eq(sessions.userId, t.userId));
    const actor: Ctx = { userId: t.userId, orgId: t.orgId, role: "employee", employeeId: null, displayName: u.displayName, locale: "en" };
    await audit(tx, actor, { action: t.kind === "invite" ? "user.invite.accept" : "user.password_reset.complete", entityType: "user", entityId: t.userId });
    await rememberDevice(tx, u.email, meta);
    const session = await openSession(tx, t.userId, t.orgId, meta);
    return { token: session.token, expiresAt: session.expiresAt };
  });
}

// ---------- Own account ----------

export async function myAccount(db: Executor, ctx: Ctx) {
  const [u] = await db.select({ email: users.email, displayName: users.displayName, locale: users.locale }).from(users).where(eq(users.id, ctx.userId));
  const mine = await db
    .select({ id: sessions.id, createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt, userAgent: sessions.userAgent, ip: sessions.ip, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.userId, ctx.userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.lastSeenAt));
  return { ...u, sessions: mine.map((s) => ({ ...s, current: s.id === ctx.sessionId })) };
}

export async function updateMyProfile(db: DB, ctx: Ctx, raw: unknown) {
  const input = z.object({ displayName: z.string().trim().min(2).max(160).optional(), locale: z.enum(["en", "ar"]).optional() }).parse(raw);
  return db.transaction(async (tx) => {
    await tx.update(users).set(input).where(eq(users.id, ctx.userId));
    await audit(tx, ctx, { action: "account.profile.update", entityType: "user", entityId: ctx.userId, after: input });
    return { ok: true };
  });
}

export async function changeMyPassword(db: DB, ctx: Ctx, raw: unknown) {
  const input = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordSchema }).parse(raw);
  const [u] = await db.select().from(users).where(eq(users.id, ctx.userId));
  if (!u || !(await verifyPassword(input.currentPassword, u.passwordHash))) {
    throw new AppError(422, "wrong_password", "The current password is incorrect.");
  }
  const passwordHash = await hashPassword(input.newPassword);
  return db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, ctx.userId));
    // Any reset link still outstanding would otherwise undo this change.
    await revokeAllTokens(tx, ctx.userId);
    // Keep this device signed in, sign out every other one.
    await tx.delete(sessions).where(and(eq(sessions.userId, ctx.userId), ...(ctx.sessionId ? [ne(sessions.id, ctx.sessionId)] : [])));
    await audit(tx, ctx, { action: "account.password.change", entityType: "user", entityId: ctx.userId });
    return { ok: true };
  });
}

export async function revokeMySession(db: DB, ctx: Ctx, sessionId: string) {
  const removed = await db.delete(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, ctx.userId))).returning({ id: sessions.id });
  if (removed.length === 0) throw notFound("Session");
  await audit(db, ctx, { action: "account.session.revoke", entityType: "user", entityId: ctx.userId });
  return { ok: true };
}

// ---------- Organization ----------

export async function getOrganization(db: Executor, ctx: Ctx) {
  return first(await db.select().from(organizations).where(eq(organizations.id, ctx.orgId)), "Organization");
}

export async function updateOrganization(db: DB, ctx: Ctx, raw: unknown) {
  requirePermission(ctx, "org.configure");
  const input = z.object({ name: z.string().trim().min(2).max(160).optional(), defaultLocale: z.enum(["en", "ar"]).optional() }).parse(raw);
  const before = await getOrganization(db, ctx);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(organizations).set(input).where(eq(organizations.id, ctx.orgId)).returning();
    await audit(tx, ctx, { action: "organization.update", entityType: "organization", entityId: ctx.orgId, before, after: row });
    return row;
  });
}
