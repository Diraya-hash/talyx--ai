// Phase 2.6 authentication hardening and audit integrity (findings C-4, C-5,
// C-6, C-7, C-8 of the production readiness audit).

import { and, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { hashPassword } from "@/server/auth/password";
import {
  hashToken,
  isLockedOut,
  LOCKOUT,
  login,
  logout,
  purgeExpired,
  RESET_REQUESTS_PER_HOUR,
  resolveSession,
  sessionIdleMs,
} from "@/server/auth/session";
import { dispatch, routes } from "@/server/api/router";
import { trustedClientIp } from "@/server/net";
import * as usersSvc from "@/server/services/users";
import { as, EMAIL, PASSWORD, setupDb, teardownDb } from "../setup-db";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { securityHeaders } = require("../../security-headers.js") as {
  securityHeaders: (env: { nodeEnv?: string; disableHsts?: string }) => { key: string; value: string }[];
};

let db: DB;
const KNOWN_DEVICE = "known-device-of-the-real-user-0001";
const tokenOf = (path: string) => path.split("/").pop()!;

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);
beforeEach(async () => {
  await db.delete(s.loginAttempts);
});

describe("trusted client IP (no arbitrary forwarded headers)", () => {
  const h = (xff?: string) => new Headers(xff ? { "x-forwarded-for": xff } : {});
  it("ignores X-Forwarded-For unless proxy hops are configured", () => {
    expect(trustedClientIp(h("203.0.113.7"), 0)).toBeNull();
    expect(trustedClientIp(new Headers({ "x-real-ip": "203.0.113.7" }), 0)).toBeNull();
  });
  it("takes the address the trusted proxy appended, not client-supplied entries", () => {
    // Client forged "1.1.1.1"; the single trusted proxy appended the real peer.
    expect(trustedClientIp(h("1.1.1.1, 198.51.100.20"), 1)).toBe("198.51.100.20");
    expect(trustedClientIp(h("1.1.1.1, 198.51.100.20, 10.0.0.2"), 2)).toBe("198.51.100.20");
  });
  it("returns null for short chains and non-IP values", () => {
    expect(trustedClientIp(h("198.51.100.20"), 2)).toBeNull();
    expect(trustedClientIp(h("1.1.1.1, not-an-ip"), 1)).toBeNull();
    expect(trustedClientIp(h(), 1)).toBeNull();
  });
});

describe("login lockout cannot be used to lock a user out of their own device", () => {
  it("attacker failures lock unknown devices but not the user's known device", async () => {
    // The real user has signed in before on this device.
    expect(await login(db, EMAIL.sup1, PASSWORD, { deviceId: KNOWN_DEVICE })).not.toBeNull();
    // An attacker exhausts the per-email budget from devices without the cookie.
    for (let i = 0; i < LOCKOUT.maxPerEmail; i++) {
      expect(await login(db, EMAIL.sup1, "wrong-password", { deviceId: `attacker-device-${i}-xxxxxxxxxxxx` })).toBeNull();
    }
    await expect(login(db, EMAIL.sup1, PASSWORD, { deviceId: "fresh-attacker-device-xxxxxxxx" })).rejects.toMatchObject({ status: 429 });
    await expect(login(db, EMAIL.sup1, PASSWORD, {})).rejects.toMatchObject({ status: 429 });
    // The real user on their known device is unaffected.
    expect(await login(db, EMAIL.sup1, PASSWORD, { deviceId: KNOWN_DEVICE })).not.toBeNull();
  });

  it("a known device is locked by its own repeated failures", async () => {
    expect(await login(db, EMAIL.sup2, PASSWORD, { deviceId: KNOWN_DEVICE })).not.toBeNull();
    for (let i = 0; i < LOCKOUT.maxPerKnownDevice; i++) expect(await login(db, EMAIL.sup2, "wrong", { deviceId: KNOWN_DEVICE })).toBeNull();
    await expect(login(db, EMAIL.sup2, PASSWORD, { deviceId: KNOWN_DEVICE })).rejects.toMatchObject({ status: 429, code: "locked" });
  });

  it("answers identically for unknown accounts (no enumeration through the lock)", async () => {
    for (let i = 0; i < LOCKOUT.maxPerEmail; i++) expect(await login(db, "nobody@demo.talyx.local", "x")).toBeNull();
    await expect(login(db, "nobody@demo.talyx.local", "x")).rejects.toMatchObject({ status: 429, code: "locked" });
  });

  it("applies the per-IP limit only to a trusted IP, and only to unrecognized devices", async () => {
    const ip = "198.51.100.77";
    await db.insert(s.loginAttempts).values(Array.from({ length: LOCKOUT.maxPerIp }, (_, i) => ({ email: `spray${i}@x.local`, ip, success: false })));
    expect(await isLockedOut(db, EMAIL.cto, { ip })).toBe(true);
    expect(await isLockedOut(db, EMAIL.cto, { ip: null })).toBe(false);
    expect(await login(db, EMAIL.cto, PASSWORD, { deviceId: KNOWN_DEVICE })).not.toBeNull();
    expect(await isLockedOut(db, EMAIL.cto, { ip, deviceId: KNOWN_DEVICE })).toBe(false);
  });

  it("stores only a hash of the device identifier", async () => {
    await login(db, EMAIL.analyst, PASSWORD, { deviceId: KNOWN_DEVICE });
    const rows = await db.select().from(s.loginAttempts).where(eq(s.loginAttempts.email, EMAIL.analyst));
    expect(rows.every((r) => r.deviceHash !== KNOWN_DEVICE && !String(r.deviceHash).includes(KNOWN_DEVICE))).toBe(true);
  });
});

describe("password reset links", () => {
  it("anonymous requests never revoke a link an administrator issued, and are capped per hour", async () => {
    const admin = await as(db, EMAIL.admin);
    const victim = await as(db, EMAIL.englead);
    const issued = await usersSvc.issuePasswordReset(db, admin, victim.userId);
    const deliveries = [];
    for (let i = 0; i < RESET_REQUESTS_PER_HOUR + 2; i++) deliveries.push((await usersSvc.requestPasswordReset(db, EMAIL.englead)).deliver);
    expect(deliveries.filter(Boolean)).toHaveLength(RESET_REQUESTS_PER_HOUR);
    // The administrator's link still works.
    expect((await usersSvc.describeToken(db, tokenOf(issued.path)))?.kind).toBe("password_reset");
    const session = await usersSvc.completeToken(db, { token: tokenOf(issued.path), password: "New-Password-2026" });
    expect(session.token).toBeTruthy();
    // Completing one link voids every other outstanding link, and the used one is single-use.
    for (const d of deliveries.filter(Boolean)) expect(await usersSvc.describeToken(db, tokenOf(d!.path))).toBeNull();
    await expect(usersSvc.completeToken(db, { token: tokenOf(issued.path), password: "Another-Pass-2026" })).rejects.toMatchObject({ status: 422, code: "token_invalid" });
    // Restore the demo password for other tests.
    await db.update(s.users).set({ passwordHash: await hashPassword(PASSWORD) }).where(eq(s.users.id, victim.userId));
  });

  it("expired links are refused", async () => {
    const admin = await as(db, EMAIL.admin);
    const victim = await as(db, EMAIL.vpops);
    const issued = await usersSvc.issuePasswordReset(db, admin, victim.userId);
    await db.update(s.userTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.userTokens.tokenHash, hashToken(tokenOf(issued.path))));
    await expect(usersSvc.completeToken(db, { token: tokenOf(issued.path), password: "New-Password-2026" })).rejects.toMatchObject({ code: "token_invalid" });
  });

  it("an administrator re-issuing a link still replaces the earlier one", async () => {
    const admin = await as(db, EMAIL.admin);
    const victim = await as(db, EMAIL.opsmgr);
    const first = await usersSvc.issuePasswordReset(db, admin, victim.userId);
    await usersSvc.issuePasswordReset(db, admin, victim.userId);
    expect(await usersSvc.describeToken(db, tokenOf(first.path))).toBeNull();
  });
});

describe("sessions: idle timeout and housekeeping", () => {
  it("ends a session idle longer than the idle timeout", async () => {
    const ok = await login(db, EMAIL.sup1, PASSWORD, { deviceId: KNOWN_DEVICE });
    expect(await resolveSession(db, ok!.token)).not.toBeNull();
    await db.update(s.sessions).set({ lastSeenAt: new Date(Date.now() - sessionIdleMs() - 60_000) }).where(eq(s.sessions.tokenHash, hashToken(ok!.token)));
    expect(await resolveSession(db, ok!.token)).toBeNull();
    expect(await db.select().from(s.sessions).where(eq(s.sessions.tokenHash, hashToken(ok!.token)))).toHaveLength(0);
  });

  it("purges expired sessions, old login attempts and spent tokens, keeping current ones", async () => {
    const live = await login(db, EMAIL.sup2, PASSWORD, { deviceId: KNOWN_DEVICE });
    const stale = await login(db, EMAIL.cto, PASSWORD, { deviceId: KNOWN_DEVICE });
    await db.update(s.sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.sessions.tokenHash, hashToken(stale!.token)));
    const old = new Date(Date.now() - 100 * 86_400_000);
    await db.insert(s.loginAttempts).values([
      { email: "old@x.local", success: false, createdAt: old },
      { email: "old@x.local", success: true, createdAt: old },
      { email: "recent@x.local", success: false },
    ]);
    const admin = await as(db, EMAIL.admin);
    const victim = await as(db, EMAIL.analyst);
    const spent = await usersSvc.issuePasswordReset(db, admin, victim.userId);
    await db.update(s.userTokens).set({ usedAt: old, createdAt: old }).where(eq(s.userTokens.tokenHash, hashToken(tokenOf(spent.path))));

    const removed = await purgeExpired(db);
    expect(removed.sessions).toBeGreaterThanOrEqual(1);
    expect(removed.loginAttempts).toBeGreaterThanOrEqual(2);
    expect(removed.tokens).toBeGreaterThanOrEqual(1);
    expect(await resolveSession(db, live!.token)).not.toBeNull();
    expect(await db.select().from(s.loginAttempts).where(eq(s.loginAttempts.email, "recent@x.local"))).toHaveLength(1);
    expect(await db.select().from(s.loginAttempts).where(eq(s.loginAttempts.email, "old@x.local"))).toHaveLength(0);
  });
});

describe("audit trail", () => {
  const latest = async (action: string) =>
    (await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, action)).orderBy(desc(s.auditLogs.createdAt)).limit(1))[0];

  it("records sign-in and sign-out without tokens, hashes or device ids", async () => {
    const ok = await login(db, EMAIL.hr, PASSWORD, { deviceId: KNOWN_DEVICE });
    const ctx = await as(db, EMAIL.hr);
    const signIn = await latest("auth.sign_in");
    expect(signIn.actorUserId).toBe(ctx.userId);
    await logout(db, ok!.token);
    const signOut = await latest("auth.sign_out");
    expect(signOut.actorUserId).toBe(ctx.userId);
    const text = JSON.stringify([signIn, signOut]);
    for (const secret of [ok!.token, hashToken(ok!.token), KNOWN_DEVICE, PASSWORD]) expect(text).not.toContain(secret);
  });

  it("records administrative account actions", async () => {
    const admin = await as(db, EMAIL.admin);
    const target = await as(db, EMAIL.sup2);
    await usersSvc.revokeUserSessions(db, admin, target.userId);
    await usersSvc.setUserActive(db, admin, target.userId, { active: false, reason: "Leave of absence" });
    await usersSvc.setUserActive(db, admin, target.userId, { active: true, reason: "Returned to work" });
    for (const action of ["user.sessions.revoke", "user.deactivate", "user.activate", "user.password_reset.issue"]) {
      const row = await latest(action);
      expect(row, action).toBeTruthy();
      expect(row.actorUserId).toBe(admin.userId);
    }
  });

  /** Drizzle wraps driver errors; the trigger's message is on `cause`. */
  const refusedAppendOnly = async (q: Promise<unknown>) => {
    const err = (await q.then(() => null, (e) => e)) as { message?: string; cause?: { message?: string; code?: string } } | null;
    expect(err, "write to audit_logs must be refused").not.toBeNull();
    expect(err!.cause?.message ?? err!.message).toMatch(/append-only/);
    expect(err!.cause?.code).toBe("42501");
  };

  it("is append-only in the database: UPDATE and DELETE are refused, history is preserved", async () => {
    const [row] = await db.select().from(s.auditLogs).limit(1);
    const total = (await db.select({ n: sql<number>`count(*)::int` }).from(s.auditLogs))[0].n;
    await refusedAppendOnly(db.update(s.auditLogs).set({ action: "tampered" }).where(eq(s.auditLogs.id, row.id)).then());
    await refusedAppendOnly(db.update(s.auditLogs).set({ actorUserId: null, reason: "x" }).where(eq(s.auditLogs.id, row.id)).then());
    await refusedAppendOnly(db.delete(s.auditLogs).where(eq(s.auditLogs.id, row.id)).then());
    expect((await db.select().from(s.auditLogs).where(eq(s.auditLogs.id, row.id)))[0]).toEqual(row);
    expect((await db.select({ n: sql<number>`count(*)::int` }).from(s.auditLogs))[0].n).toBe(total);
  });

  it("still lets a deleted user's entries keep their history (actor set to null)", async () => {
    const [org] = await db.select().from(s.organizations).limit(1);
    const [u] = await db.insert(s.users).values({ email: "temp.actor@x.local", passwordHash: "!invited", displayName: "Temp" }).returning();
    await db.insert(s.auditLogs).values({ orgId: org.id, actorUserId: u.id, action: "test.event", entityType: "user", entityId: u.id });
    await db.delete(s.users).where(eq(s.users.id, u.id));
    const [kept] = await db.select().from(s.auditLogs).where(and(eq(s.auditLogs.action, "test.event"), eq(s.auditLogs.entityId, u.id)));
    expect(kept.actorUserId).toBeNull();
  });

  it("exposes no API route that modifies or deletes audit records", async () => {
    expect(routes.filter((r) => r.pattern.startsWith("audit")).map((r) => r.method)).toEqual(["GET"]);
    const session = await login(db, EMAIL.admin, PASSWORD, { deviceId: KNOWN_DEVICE });
    for (const method of ["POST", "PATCH", "DELETE"]) {
      const req = new Request("http://talyx.test/api/v1/audit", { method, headers: { host: "talyx.test", origin: "http://talyx.test", "content-type": "application/json" }, body: "{}" });
      const res = await dispatch(db, req, ["audit"], session!.token);
      expect([404, 405]).toContain(res.status);
    }
  });
});

describe("transport security headers", () => {
  const hsts = (env: { nodeEnv?: string; disableHsts?: string }) => securityHeaders(env).find((h) => h.key === "Strict-Transport-Security");
  it("sends HSTS in production only", () => {
    expect(hsts({ nodeEnv: "production" })?.value).toBe("max-age=63072000; includeSubDomains");
    expect(hsts({ nodeEnv: "development" })).toBeUndefined();
    expect(hsts({ nodeEnv: "production", disableHsts: "1" })).toBeUndefined();
  });
  it("keeps the existing security headers", () => {
    const keys = securityHeaders({ nodeEnv: "production" }).map((h) => h.key);
    for (const k of ["Content-Security-Policy", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"]) expect(keys).toContain(k);
  });
});
