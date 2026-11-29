import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { loginAttempts, memberships, sessions, userTokens, users } from "@/db/schema";
import type { Ctx } from "../context";
import { AppError } from "../errors";
import { verifyPassword } from "./password";

export const SESSION_COOKIE = "talyx_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

/** Lockout policy: failures within the window, per email and per source IP. */
export const LOCKOUT = { windowMs: 15 * 60 * 1000, maxPerEmail: 5, maxPerIp: 30 };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

// A real scrypt hash of a random value, so unknown emails cost the same time to check.
const DUMMY_HASH = "scrypt:16384:AAAAAAAAAAAAAAAAAAAAAA==:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export type LoginMeta = { ip?: string | null; userAgent?: string | null };

async function recentFailures(db: Executor, column: "email" | "ip", value: string) {
  const since = new Date(Date.now() - LOCKOUT.windowMs);
  const col = column === "email" ? loginAttempts.email : loginAttempts.ip;
  const [r] = await db
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(col, value), eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since)));
  return r?.n ?? 0;
}

/**
 * Verify credentials and open a session. Returns the raw token (only ever sent
 * in a cookie), null for bad credentials, and throws 429 while locked out.
 */
export async function login(
  db: Executor,
  rawEmail: string,
  password: string,
  meta: LoginMeta = {}
): Promise<{ token: string; expiresAt: Date } | null> {
  const email = rawEmail.trim().toLowerCase();
  if ((await recentFailures(db, "email", email)) >= LOCKOUT.maxPerEmail || (meta.ip && (await recentFailures(db, "ip", meta.ip)) >= LOCKOUT.maxPerIp)) {
    throw new AppError(429, "locked", "Too many failed sign-in attempts. Try again in 15 minutes.");
  }
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  const [membership] = user ? await db.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1) : [];
  const success = !!(user && ok && user.isActive && membership);
  await db.insert(loginAttempts).values({ email, ip: meta.ip ?? null, success });
  if (!success) return null;
  return openSession(db, user!.id, membership!.orgId, meta);
}

export async function openSession(db: Executor, userId: string, orgId: string, meta: LoginMeta = {}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    orgId,
    expiresAt,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  return { token, expiresAt };
}

export async function logout(db: Executor, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Resolve a session token into a caller context, or null when missing/expired/deactivated. */
export async function resolveSession(db: Executor, token: string | undefined | null): Promise<Ctx | null> {
  if (!token) return null;
  const rows = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      userId: users.id,
      displayName: users.displayName,
      locale: users.locale,
      isActive: users.isActive,
      orgId: sessions.orgId,
      role: memberships.role,
      employeeId: memberships.employeeId,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(memberships, and(eq(memberships.userId, sessions.userId), eq(memberships.orgId, sessions.orgId)))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r || !r.isActive) return null;
  // Record activity at most once a minute.
  if (Date.now() - r.lastSeenAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, r.sessionId));
  }
  return {
    userId: r.userId,
    orgId: r.orgId,
    role: r.role,
    employeeId: r.employeeId,
    displayName: r.displayName,
    locale: r.locale === "ar" ? "ar" : "en",
    sessionId: r.sessionId,
  };
}

/** Build a context for a membership without a session (used by seed scripts and tests). */
export async function contextForUser(db: Executor, userId: string): Promise<Ctx> {
  const [r] = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      locale: users.locale,
      orgId: memberships.orgId,
      role: memberships.role,
      employeeId: memberships.employeeId,
    })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!r) throw new Error(`No membership for user ${userId}`);
  return { ...r, locale: r.locale === "ar" ? "ar" : "en" };
}

export const TOKEN_TTL_MS = { invite: 7 * 24 * 60 * 60 * 1000, password_reset: 60 * 60 * 1000 } as const;

/** Issue a single-use token; earlier unused tokens of the same kind are revoked. */
export async function issueToken(db: Executor, userId: string, orgId: string, kind: keyof typeof TOKEN_TTL_MS, createdBy: string | null) {
  await db
    .update(userTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(userTokens.userId, userId), eq(userTokens.kind, kind), isNull(userTokens.usedAt)));
  const token = newToken();
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS[kind]);
  await db.insert(userTokens).values({ userId, orgId, kind, tokenHash: hashToken(token), expiresAt, createdBy });
  return { token, expiresAt };
}

/** Look up a usable token (unused, unexpired). */
export async function findToken(db: Executor, token: string) {
  const [row] = await db
    .select()
    .from(userTokens)
    .where(and(eq(userTokens.tokenHash, hashToken(token)), isNull(userTokens.usedAt), gt(userTokens.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}
