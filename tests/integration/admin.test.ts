// Priority 1 + 6: configuration drives business logic; account lifecycle is secure.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { DomainError } from "@/domain/performance";
import { LOCKOUT, login, resolveSession } from "@/server/auth/session";
import * as cfg from "@/server/services/config";
import * as orgSvc from "@/server/services/org";
import * as perf from "@/server/services/performance";
import * as users from "@/server/services/users";
import { positionFit } from "@/server/services/shared";
import { as, EMAIL, employeeByNo, PASSWORD, setupDb, teardownDb } from "../setup-db";

let db: DB;
const status = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    if (e instanceof AppError) return e.status;
    if (e instanceof DomainError) return 422;
    if ((e as { name?: string }).name === "ZodError") return 422;
    throw e;
  }
};
const tokenOf = (path: string) => path.split("/").pop()!;

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("configuration changes drive business logic", () => {
  it("re-typing a category re-types its competencies", async () => {
    const admin = await as(db, EMAIL.admin);
    const cats = await cfg.listCategories(db, admin);
    const leadership = cats.find((c) => c.code === "leadership")!;
    await cfg.updateCategory(db, admin, leadership.id, { type: "behavioral" });
    const [lead] = await db.select().from(s.competencies).where(eq(s.competencies.code, "LEAD-PEOPLE"));
    expect(lead.category).toBe("behavioral");
    await cfg.updateCategory(db, admin, leadership.id, { type: "leadership" });
  });

  it("new competencies take their rule type from the configured category", async () => {
    const admin = await as(db, EMAIL.admin);
    const cat = await cfg.createCategory(db, admin, { code: "digital", name: "Digital", type: "technical" });
    const c = await orgSvc.createCompetency(db, admin, { code: "AI-LIT", categoryId: cat.id, name: "AI literacy" });
    expect(c.category).toBe("technical");
    expect(c.categoryId).toBe(cat.id);
  });

  it("a cycle's rating scale bounds the ratings reviewers can give", async () => {
    const hr = await as(db, EMAIL.hr);
    const scale = await cfg.createRatingScale(db, hr, {
      name: "Four point",
      points: [
        { value: 1, label: "Below" },
        { value: 2, label: "Partly meets" },
        { value: 3, label: "Meets" },
        { value: 4, label: "Exceeds" },
      ],
    });
    const cycle = await perf.createCycle(db, hr, { name: "FY2027 pilot", periodStart: "2027-01-01", periodEnd: "2027-12-31", ratingScaleId: scale.id });
    expect(cycle.ratingScaleMax).toBe(4);
    // Changing the number of points is allowed while the cycle is a draft...
    await cfg.updateRatingScale(db, hr, scale.id, { points: [...scale.points, { value: 5, label: "Far exceeds" }] });
    expect((await perf.getCycle(db, hr, cycle.id)).ratingScaleMax).toBe(5);
    // ...but not once it is live.
    await perf.advanceCycle(db, hr, cycle.id);
    expect(await status(cfg.updateRatingScale(db, hr, scale.id, { points: scale.points }))).toBe(409);
    expect(await status(cfg.updateCycle(db, hr, cycle.id, { ratingScaleId: scale.id }))).toBe(409);
    // Labels stay editable.
    expect(await status(cfg.updateRatingScale(db, hr, scale.id, { name: "Four/five point" }))).toBe(200);
  });

  it("position requirements change the measured competency gaps", async () => {
    const admin = await as(db, EMAIL.admin);
    const reem = await employeeByNo(db, "E004");
    const comps = await orgSvc.listCompetencies(db, admin);
    const data = comps.find((c) => c.code === "DATA")!;
    await orgSvc.setPositionRequirements(db, admin, reem.positionId!, { requirements: [{ competencyId: data.id, requiredLevel: 4 }] });
    const fit = await positionFit(db, admin.orgId, reem.positionId!, reem.id);
    expect(fit.map((f) => f.competencyId)).toEqual([data.id]);
  });

  it("changing a manager changes who can see the employee", async () => {
    const admin = await as(db, EMAIL.admin);
    const omar = await employeeByNo(db, "E005");
    const cto = await employeeByNo(db, "E007");
    const tariq = await as(db, EMAIL.cto);
    expect(await status(orgSvc.getEmployee(db, tariq, omar.id))).toBe(403);
    await cfg.updateEmployee(db, admin, omar.id, { managerId: cto.id });
    expect(await status(orgSvc.getEmployee(db, tariq, omar.id))).toBe(200);
  });

  it("rejects circular reporting lines and non-admin configuration", async () => {
    const admin = await as(db, EMAIL.admin);
    const ceo = await employeeByNo(db, "E001");
    const khalid = await employeeByNo(db, "E003");
    expect(await status(cfg.updateEmployee(db, admin, ceo.id, { managerId: khalid.id }))).toBe(422);
    const hr = await as(db, EMAIL.hr);
    expect(await status(cfg.updateEmployee(db, hr, khalid.id, { fullName: "Changed" }))).toBe(403);
    expect(await status(cfg.setProficiencyLevels(db, admin, { levels: [{ level: 1, label: "One" }] }))).toBe(422);
  });

  it("terminating an employee deactivates their account and sessions", async () => {
    const admin = await as(db, EMAIL.admin);
    const session = await login(db, EMAIL.analyst, PASSWORD);
    const analyst = await employeeByNo(db, "E014");
    await cfg.updateEmployee(db, admin, analyst.id, { status: "terminated" });
    expect(await resolveSession(db, session!.token)).toBeNull();
    expect(await login(db, EMAIL.analyst, PASSWORD)).toBeNull();
  });
});

describe("user and account management", () => {
  it("runs the invitation flow end to end", async () => {
    const admin = await as(db, EMAIL.admin);
    const invite = await users.inviteUser(db, admin, { email: "new.hire@demo.talyx.local", displayName: "New Hire", role: "employee" });
    expect(await login(db, "new.hire@demo.talyx.local", "anything-123")).toBeNull();
    const token = tokenOf(invite.path);
    expect((await users.describeToken(db, token))?.kind).toBe("invite");
    expect(await status(users.completeToken(db, { token, password: "short" }))).toBe(422);
    const session = await users.completeToken(db, { token, password: "Welcome-2026-team" });
    expect((await resolveSession(db, session.token))?.role).toBe("employee");
    // Single use.
    expect(await status(users.completeToken(db, { token, password: "Welcome-2026-team" }))).toBe(422);
    expect(await login(db, "new.hire@demo.talyx.local", "Welcome-2026-team")).not.toBeNull();
    const audits = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "user.invite.accept"));
    expect(audits.length).toBe(1);
  });

  it("applies role changes immediately and protects the last administrator", async () => {
    const admin = await as(db, EMAIL.admin);
    const reem = await as(db, EMAIL.sup1);
    const session = await login(db, EMAIL.sup1, PASSWORD);
    await users.updateMember(db, admin, reem.userId, { role: "manager" });
    expect((await resolveSession(db, session!.token))?.role).toBe("manager");
    await users.updateMember(db, admin, reem.userId, { role: "employee" });
    expect(await status(users.updateMember(db, admin, admin.userId, { role: "hrbp" }))).toBe(403);
    expect(await status(users.setUserActive(db, admin, admin.userId, { active: false, reason: "Testing self" }))).toBe(403);
    const hr = await as(db, EMAIL.hr);
    expect(await status(users.listUsers(db, hr))).toBe(403);
  });

  it("deactivation ends sessions and blocks sign-in until reactivated", async () => {
    const admin = await as(db, EMAIL.admin);
    const omar = await as(db, EMAIL.sup2);
    const session = await login(db, EMAIL.sup2, PASSWORD);
    await users.setUserActive(db, admin, omar.userId, { active: false, reason: "Leaver" });
    expect(await resolveSession(db, session!.token)).toBeNull();
    expect(await login(db, EMAIL.sup2, PASSWORD)).toBeNull();
    await users.setUserActive(db, admin, omar.userId, { active: true, reason: "Returned" });
    expect(await login(db, EMAIL.sup2, PASSWORD)).not.toBeNull();
  });

  it("password reset links are single use and sign out other devices", async () => {
    const admin = await as(db, EMAIL.admin);
    const mo = await as(db, EMAIL.englead);
    const old = await login(db, EMAIL.englead, PASSWORD);
    const { path } = await users.issuePasswordReset(db, admin, mo.userId);
    await users.completeToken(db, { token: tokenOf(path), password: "Fresh-password-77" });
    expect(await resolveSession(db, old!.token)).toBeNull();
    expect(await login(db, EMAIL.englead, PASSWORD)).toBeNull();
    expect(await login(db, EMAIL.englead, "Fresh-password-77")).not.toBeNull();
  });

  it("self-service reset never reveals whether an account exists", async () => {
    expect((await users.requestPasswordReset(db, "nobody@demo.talyx.local")).deliver).toBeNull();
    expect((await users.requestPasswordReset(db, EMAIL.cto)).deliver?.path).toMatch(/^\/reset\//);
  });

  it("changing your own password keeps this session and ends the others", async () => {
    const first = await login(db, EMAIL.cto, PASSWORD);
    const second = await login(db, EMAIL.cto, PASSWORD);
    const ctx = (await resolveSession(db, second!.token))!;
    expect(await status(users.changeMyPassword(db, ctx, { currentPassword: "wrong", newPassword: "Another-pass-55" }))).toBe(422);
    await users.changeMyPassword(db, ctx, { currentPassword: PASSWORD, newPassword: "Another-pass-55" });
    expect(await resolveSession(db, first!.token)).toBeNull();
    expect(await resolveSession(db, second!.token)).not.toBeNull();
    const account = await users.myAccount(db, ctx);
    expect(account.sessions.filter((x) => x.current).length).toBe(1);
  });

  it("locks an email out after repeated failures", async () => {
    for (let i = 0; i < LOCKOUT.maxPerEmail; i++) expect(await login(db, EMAIL.vpops, "wrong-password", { ip: "10.0.0.9" })).toBeNull();
    expect(await status(login(db, EMAIL.vpops, PASSWORD, { ip: "10.0.0.9" }))).toBe(429);
    // Another account from the same address is unaffected below the IP threshold.
    expect(await login(db, EMAIL.hr, PASSWORD, { ip: "10.0.0.9" })).not.toBeNull();
  });
});
