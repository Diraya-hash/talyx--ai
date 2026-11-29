import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNotNull, isNull, lt, notInArray, or } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { auditLogs, loginAttempts, memberships, sessions, userTokens, users } from "@/db/schema";
import type { Ctx } from "../context";
import { AppError } from "../errors";
import { verifyPassword } from "./password";

export const SESSION_COOKIE = "talyx_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours absolute lifetime

/** Sessions with no activity for this long are ended (TALYX_SESSION_IDLE_MINUTES, default 120). */
export function sessionIdleMs(): number {
  const minutes = Number(process.env.TALYX_SESSION_IDLE_MINUTES ?? 120);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 120) * 60 * 1000;
}

/**
 * Long-lived, httpOnly cookie identifying a browser. It is set after a
 * successful sign-in so that a device the user has signed in from before is
 * only ever locked by its OWN failures: an attacker guessing passwords from
 * elsewhere cannot lock the real user out of a device they already use.
 */
export const DEVICE_COOKIE = "talyx_device";
export const DEVICE_COOKIE_MAX_AGE_S = 60 * 60 * 24 * 365;

/**
 * Lockout policy, per 15-minute window:
 * - known device (signed in successfully for this email within knownDeviceDays):
 *   locked after `maxPerKnownDevice` failures from that same device only;
 * - any other device: locked after `maxPerEmail` failures for the email from
 *   unrecognized devices, or `maxPerIp` failures from the client IP (only when
 *   the IP comes from a trusted proxy; see server/net.ts).
 */
export const LOCKOUT = { windowMs: 15 * 60 * 1000, maxPerEmail: 5, maxPerKnownDevice: 5, maxPerIp: 30, knownDeviceDays: 90 };

/** Retention for housekeeping (see purgeExpired). */
export const RETENTION = { failedAttemptsDays: 30, successfulAttemptsDays: 90, spentTokensDays: 30 };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

// A real scrypt hash of a random value, so unknown emails cost the same time to check.
const DUMMY_HASH = "scrypt:16384:AAAAAAAAAAAAAAAAAAAAAA==:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

/** `ip` must come from trustedClientIp(); `deviceId` is the raw device cookie value. */
export type LoginMeta = { ip?: string | null; userAgent?: string | null; deviceId?: string | null };

const deviceHashOf = (deviceId: string | null | undefined) =>
  deviceId && deviceId.length >= 20 && deviceId.length <= 200 ? hashToken(`device:${deviceId}`) : null;

/** Devices that have signed in successfully as this email recently. */
async function knownDevices(db: Executor, email: string): Promise<string[]> {
  const since = new Date(Date.now() - LOCKOUT.knownDeviceDays * 86_400_000);
  const rows = await db
    .selectDistinct({ d: loginAttempts.deviceHash })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, email), eq(loginAttempts.success, true), isNotNull(loginAttempts.deviceHash), gt(loginAttempts.createdAt, since)));
  return rows.map((r) => r.d!).filter(Boolean);
}

/** Whether a sign-in attempt for `email` from this device/IP is currently refused. */
export async function isLockedOut(db: Executor, email: string, meta: LoginMeta = {}): Promise<boolean> {
  const since = new Date(Date.now() - LOCKOUT.windowMs);
  const failed = and(eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since));
  const n = async (where: ReturnType<typeof and>) => (await db.select({ n: count() }).from(loginAttempts).where(where))[0]?.n ?? 0;
  const device = deviceHashOf(meta.deviceId);
  const known = await knownDevices(db, email);
  if (device && known.includes(device)) {
    // Recognized device: only its own failures count.
    return (await n(and(failed, eq(loginAttempts.email, email), eq(loginAttempts.deviceHash, device)))) >= LOCKOUT.maxPerKnownDevice;
  }
  const unrecognized = known.length ? or(isNull(loginAttempts.deviceHash), notInArray(loginAttempts.deviceHash, known)) : undefined;
  if ((await n(and(failed, eq(loginAttempts.email, email), unrecognized))) >= LOCKOUT.maxPerEmail) return true;
  if (meta.ip && (await n(and(failed, eq(loginAttempts.ip, meta.ip), unrecognized))) >= LOCKOUT.maxPerIp) return true;
  return false;
}

/**
 * Verify credentials and open a session. Returns the raw token (only ever sent
 * in a cookie), null for bad credentials, and throws 429 while locked out.
 * The lock is checked before the password, and answers the same whether or
 * not the account exists.
 */
export async function login(
  db: Executor,
  rawEmail: string,
  password: string,
  meta: LoginMeta = {}
): Promise<{ token: string; expiresAt: Date; userId: string; orgId: string } | null> {
  const email = rawEmail.trim().toLowerCase();
  await maybePurgeExpired(db);
  if (await isLockedOut(db, email, meta)) {
    throw new AppError(429, "locked", "Too many failed sign-in attempts. Try again in 15 minutes.");
  }
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  const [membership] = user ? await db.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1) : [];
  const success = !!(user && ok && user.isActive && membership);
  await db.insert(loginAttempts).values({ email, ip: meta.ip ?? null, deviceHash: deviceHashOf(meta.deviceId), success });
  if (!success) return null;
  const session = await openSession(db, user!.id, membership!.orgId, meta);
  await recordAuthEvent(db, "auth.sign_in", user!.id, membership!.orgId, { method: "password", sessionId: session.sessionId });
  return { token: session.token, expiresAt: session.expiresAt, userId: user!.id, orgId: membership!.orgId };
}

/** Remember a device as signed in for a user (after an invitation or reset completes). */
export async function rememberDevice(db: Executor, email: string, meta: LoginMeta) {
  const deviceHash = deviceHashOf(meta.deviceId);
  if (deviceHash) await db.insert(loginAttempts).values({ email, ip: meta.ip ?? null, deviceHash, success: true });
}

/**
 * Authentication events in the audit trail. Records who and which session;
 * never the token, its hash, the password, or the device identifier.
 */
export async function recordAuthEvent(db: Executor, action: "auth.sign_in" | "auth.sign_out", userId: string, orgId: string, after: Record<string, unknown>) {
  await db.insert(auditLogs).values({ orgId, actorUserId: userId, action, entityType: "user", entityId: userId, after: after as never });
}

export async function openSession(db: Executor, userId: string, orgId: string, meta: LoginMeta = {}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const [row] = await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    orgId,
    expiresAt,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  }).returning({ id: sessions.id });
  return { token, expiresAt, sessionId: row.id };
}

/** End a session. Returns who it belonged to (for the sign-out audit record), or null. */
export async function logout(db: Executor, token: string): Promise<{ userId: string; orgId: string; sessionId: string } | null> {
  const [row] = await db
    .delete(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)))
    .returning({ userId: sessions.userId, orgId: sessions.orgId, sessionId: sessions.id });
  if (row) await recordAuthEvent(db, "auth.sign_out", row.userId, row.orgId, { sessionId: row.sessionId });
  return row ?? null;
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
  // Idle timeout: a session unused for too long is ended, whatever its absolute expiry.
  if (Date.now() - r.lastSeenAt.getTime() > sessionIdleMs()) {
    await db.delete(sessions).where(eq(sessions.id, r.sessionId));
    return null;
  }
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

/**
 * Issue a single-use token. By default earlier unused tokens of the same kind
 * are revoked (an administrator re-issuing a link). Anonymous self-service
 * requests pass `revokeExisting: false`, so nobody can invalidate a link an
 * administrator already sent just by knowing the user's email address.
 */
export async function issueToken(
  db: Executor,
  userId: string,
  orgId: string,
  kind: keyof typeof TOKEN_TTL_MS,
  createdBy: string | null,
  opts: { revokeExisting?: boolean } = {}
) {
  if (opts.revokeExisting ?? true) {
    await db
      .update(userTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(userTokens.userId, userId), eq(userTokens.kind, kind), isNull(userTokens.usedAt)));
  }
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

/** Revoke every outstanding (unused) token of a user, of every kind. */
export async function revokeAllTokens(db: Executor, userId: string) {
  await db.update(userTokens).set({ usedAt: new Date() }).where(and(eq(userTokens.userId, userId), isNull(userTokens.usedAt)));
}

/** Self-service reset requests allowed per user per hour; further requests are silently dropped. */
export const RESET_REQUESTS_PER_HOUR = 3;

export async function recentSelfServiceResets(db: Executor, userId: string) {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const [r] = await db
    .select({ n: count() })
    .from(userTokens)
    .where(and(eq(userTokens.userId, userId), eq(userTokens.kind, "password_reset"), isNull(userTokens.createdBy), gt(userTokens.createdAt, since)));
  return r?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Housekeeping
// ---------------------------------------------------------------------------

/**
 * Delete expired and idle sessions, old login attempts and spent tokens.
 * Safe to run at any time and from several processes. Runs opportunistically
 * on sign-in (at most every 10 minutes per process) and from
 * `npm run db:maintenance` for a scheduler (cron, Kubernetes CronJob, ...).
 */
export async function purgeExpired(db: Executor, now = new Date()) {
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const s = await db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, now), lt(sessions.lastSeenAt, new Date(now.getTime() - sessionIdleMs()))))
    .returning({ id: sessions.id });
  const a = await db
    .delete(loginAttempts)
    .where(
      or(
        and(eq(loginAttempts.success, false), lt(loginAttempts.createdAt, daysAgo(RETENTION.failedAttemptsDays))),
        lt(loginAttempts.createdAt, daysAgo(RETENTION.successfulAttemptsDays))
      )
    )
    .returning({ id: loginAttempts.id });
  const t = await db
    .delete(userTokens)
    .where(and(or(isNotNull(userTokens.usedAt), lt(userTokens.expiresAt, now)), lt(userTokens.createdAt, daysAgo(RETENTION.spentTokensDays))))
    .returning({ id: userTokens.id });
  return { sessions: s.length, loginAttempts: a.length, tokens: t.length };
}

let lastPurge = 0;
async function maybePurgeExpired(db: Executor) {
  if (Date.now() - lastPurge < 10 * 60 * 1000) return;
  lastPurge = Date.now();
  try {
    await purgeExpired(db);
  } catch {
    // Housekeeping must never break sign-in; the scheduled job is the backstop.
  }
}
