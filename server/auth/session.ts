import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Executor } from "@/db/client";
import { memberships, sessions, users } from "@/db/schema";
import type { Ctx } from "../context";
import { verifyPassword } from "./password";

export const SESSION_COOKIE = "talyx_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Verify credentials and open a session. Returns the raw token (only ever sent in a cookie). */
export async function login(
  db: Executor,
  email: string,
  password: string
): Promise<{ token: string; expiresAt: Date } | null> {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  // Always run a hash comparison so response time does not reveal whether the email exists.
  const ok = await verifyPassword(
    password,
    user?.passwordHash ?? "scrypt:16384:AAAAAAAAAAAAAAAAAAAAAA==:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="
  );
  if (!user || !ok || !user.isActive) return null;
  const [membership] = await db.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1);
  if (!membership) return null;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId: user.id, orgId: membership.orgId, expiresAt });
  return { token, expiresAt };
}

export async function logout(db: Executor, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Resolve a session token into a caller context, or null when missing/expired. */
export async function resolveSession(db: Executor, token: string | undefined | null): Promise<Ctx | null> {
  if (!token) return null;
  const rows = await db
    .select({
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
  return {
    userId: r.userId,
    orgId: r.orgId,
    role: r.role,
    employeeId: r.employeeId,
    displayName: r.displayName,
    locale: r.locale === "ar" ? "ar" : "en",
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

