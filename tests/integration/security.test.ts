// Tenant isolation, authentication and the HTTP API boundary.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { hashPassword } from "@/server/auth/password";
import { contextForUser, login, resolveSession } from "@/server/auth/session";
import { dispatch } from "@/server/api/router";
import * as orgSvc from "@/server/services/org";
import { as, EMAIL, employeeByNo, PASSWORD, setupDb, teardownDb } from "../setup-db";

let db: DB;
let otherEmployeeId: string;
let otherCtx: Awaited<ReturnType<typeof contextForUser>>;

beforeAll(async () => {
  db = await setupDb();
  // A second tenant with one employee.
  const [org] = await db.insert(s.organizations).values({ name: "Other Co", slug: "other-co" }).returning();
  const [emp] = await db.insert(s.employees).values({ orgId: org.id, employeeNo: "X1", fullName: "Other Person", email: "x@other.local" }).returning();
  const [u] = await db.insert(s.users).values({ email: "hr@other.local", passwordHash: await hashPassword(PASSWORD), displayName: "Other HR" }).returning();
  await db.insert(s.memberships).values({ userId: u.id, orgId: org.id, role: "hrbp", employeeId: emp.id });
  otherEmployeeId = emp.id;
  otherCtx = await contextForUser(db, u.id);
});
afterAll(teardownDb);

describe("tenant isolation", () => {
  it("never returns another organization's employees", async () => {
    const hr = await as(db, EMAIL.hr);
    const list = await orgSvc.listEmployees(db, hr);
    expect(list.some((e) => e.id === otherEmployeeId)).toBe(false);
    await expect(orgSvc.getEmployee(db, hr, otherEmployeeId)).rejects.toMatchObject({ status: 404 });
    const otherList = await orgSvc.listEmployees(db, otherCtx);
    expect(otherList.map((e) => e.fullName)).toEqual(["Other Person"]);
  });

  it("cannot reference another tenant's records when writing", async () => {
    const khalid = await employeeByNo(db, "E003");
    await expect(
      orgSvc.recordCompetencyAssessment(db, otherCtx, khalid.id, { competencyId: "3f1d0c8e-8a5b-4c1e-9d2f-1a2b3c4d5e6f", level: 3, source: "manager", evidence: "Cross-tenant attempt" })
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("authentication", () => {
  it("issues a session for valid credentials only, storing a hash of the token", async () => {
    expect(await login(db, EMAIL.sup1, "wrong")).toBeNull();
    const ok = await login(db, EMAIL.sup1, PASSWORD);
    expect(ok?.token).toBeTruthy();
    const ctx = await resolveSession(db, ok!.token);
    expect(ctx?.role).toBe("employee");
    const rows = await db.select().from(s.sessions);
    expect(rows.some((r) => r.tokenHash === ok!.token)).toBe(false);
    expect(await resolveSession(db, "forged-token")).toBeNull();
  });
});

describe("HTTP API boundary", () => {
  const base = "http://talyx.test";
  const req = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request(`${base}/api/v1/${path}`, {
      method,
      headers: { host: "talyx.test", "content-type": "application/json", ...(method !== "GET" ? { origin: base } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const call = async (r: Request, token?: string) => {
    const segments = new URL(r.url).pathname.replace(/^\/api\/v1\//, "").split("/");
    const res = await dispatch(db, r, segments, token);
    return { status: res.status, body: await res.json() };
  };

  it("rejects missing sessions, cross-origin writes, unknown routes and invalid input", async () => {
    expect((await call(req("GET", "employees"))).status).toBe(401);
    const session = await login(db, EMAIL.hr, PASSWORD);
    const token = session!.token;
    expect((await call(req("POST", "cycles", {}, { origin: "https://evil.example" }), token)).status).toBe(403);
    expect((await call(req("GET", "nope"), token)).status).toBe(404);
    const invalid = await call(req("POST", "cycles", { name: "x" }), token);
    expect(invalid.status).toBe(422);
    expect(invalid.body.error).toBe("validation_failed");
  });

  it("serves scoped data through the API", async () => {
    const session = await login(db, EMAIL.sup1, PASSWORD);
    const res = await call(req("GET", "employees"), session!.token);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect((await call(req("GET", "succession"), session!.token)).status).toBe(403);
  });
});
