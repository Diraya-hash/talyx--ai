// Cross-organization reference regression suite (Phase 2.6, finding C-1).
//
// For every write that accepts a client-supplied id, an administrator of
// organization B must be able to reference B's own records and must NOT be
// able to reference organization A's. A rejected write creates or changes
// nothing, and its error is identical to the one for an id that does not
// exist, so it reveals nothing about the foreign record.

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { hashPassword } from "@/server/auth/password";
import { contextForUser, login } from "@/server/auth/session";
import { dispatch } from "@/server/api/router";
import { toErrorBody } from "@/server/errors";
import type { Ctx } from "@/server/context";
import * as cfg from "@/server/services/config";
import * as idp from "@/server/services/idp";
import * as learn from "@/server/services/learning";
import * as lna from "@/server/services/lna";
import * as org from "@/server/services/org";
import * as perf from "@/server/services/performance";
import * as tint from "@/server/services/talent-intel";
import * as talent from "@/server/services/talent";
import { PASSWORD, setupDb, teardownDb } from "../setup-db";

let db: DB;
let b: Ctx;
let B: { id: string };
/** Org A (the seeded tenant) records the attacker tries to reference. */
const A = {} as {
  dept: typeof s.departments.$inferSelect;
  pos: typeof s.positions.$inferSelect;
  comp: typeof s.competencies.$inferSelect;
  cycle: typeof s.reviewCycles.$inferSelect;
  path: typeof s.learningPaths.$inferSelect;
  program: typeof s.learningPrograms.$inferSelect;
  emp: typeof s.employees.$inferSelect;
  gap: typeof s.lnaGaps.$inferSelect | undefined;
  review: typeof s.performanceReviews.$inferSelect | undefined;
};
/** Org B's own records, for the same-organization success cases. */
const own = {} as {
  dept: { id: string };
  pos: { id: string };
  comp: { id: string };
  cycle: { id: string };
  program: { id: string };
  path: { id: string };
  emp: { id: string };
  other: { id: string };
};
/** Strings that must never appear in an error returned to org B. */
let foreignStrings: string[] = [];

async function count(table: PgTable) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return r.n;
}

/**
 * Run a write expected to be refused because of a foreign reference.
 * Asserts the error shape, that nothing foreign leaks, that no row was
 * written to `table`, and that the same call with a random id fails
 * identically (no existence oracle).
 */
async function expectRefused(
  table: PgTable,
  attempt: (foreignId: string | undefined) => Promise<unknown>,
  expected: { status: number; error: string } = { status: 422, error: "invalid_reference" }
) {
  const before = await count(table);
  const err = await attempt(undefined).then(
    () => null,
    (e) => e
  );
  expect(err, "write with a foreign reference must be refused").not.toBeNull();
  const shaped = toErrorBody(err);
  expect(shaped.status).toBe(expected.status);
  expect(shaped.body.error).toBe(expected.error);
  const text = JSON.stringify(shaped.body);
  for (const f of foreignStrings) expect(text).not.toContain(f);
  expect(await count(table)).toBe(before);

  const ghost = await attempt(randomUUID()).then(
    () => null,
    (e) => e
  );
  expect(ghost).not.toBeNull();
  expect(toErrorBody(ghost)).toEqual(shaped);
}

beforeAll(async () => {
  db = await setupDb();
  const [orgA] = await db.select().from(s.organizations).limit(1);
  const firstOf = async <T>(rows: Promise<T[]>) => (await rows)[0];
  A.dept = await firstOf(db.select().from(s.departments).where(eq(s.departments.orgId, orgA.id)));
  A.pos = await firstOf(db.select().from(s.positions).where(eq(s.positions.orgId, orgA.id)));
  A.comp = await firstOf(db.select().from(s.competencies).where(eq(s.competencies.orgId, orgA.id)));
  A.cycle = await firstOf(db.select().from(s.reviewCycles).where(eq(s.reviewCycles.orgId, orgA.id)));
  A.path = await firstOf(db.select().from(s.learningPaths).where(eq(s.learningPaths.orgId, orgA.id)));
  A.program = await firstOf(db.select().from(s.learningPrograms).where(eq(s.learningPrograms.orgId, orgA.id)));
  A.emp = await firstOf(db.select().from(s.employees).where(eq(s.employees.orgId, orgA.id)));
  A.gap = await firstOf(db.select().from(s.lnaGaps).where(eq(s.lnaGaps.orgId, orgA.id)));
  A.review = await firstOf(db.select().from(s.performanceReviews).where(eq(s.performanceReviews.orgId, orgA.id)));
  for (const v of Object.values(A)) expect(v, "seed must provide org A fixtures").toBeTruthy();
  foreignStrings = [A.dept.id, A.dept.name, A.pos.id, A.pos.title, A.comp.id, A.comp.name, A.cycle.id, A.cycle.name, A.path.id, A.path.title, A.program.id, A.emp.id, A.emp.fullName];

  // Organization B: an admin linked to an employee, plus a second employee.
  [B] = await db.insert(s.organizations).values({ name: "Org B", slug: "org-b" }).returning();
  const [bEmp] = await db.insert(s.employees).values({ orgId: B.id, employeeNo: "B1", fullName: "B Admin Person", email: "b1@b.local" }).returning();
  const [bOther] = await db.insert(s.employees).values({ orgId: B.id, employeeNo: "B2", fullName: "B Other", email: "b2@b.local" }).returning();
  const [u] = await db.insert(s.users).values({ email: "admin@b.local", passwordHash: await hashPassword(PASSWORD), displayName: "B Admin" }).returning();
  await db.insert(s.memberships).values({ userId: u.id, orgId: B.id, role: "admin", employeeId: bEmp.id });
  b = await contextForUser(db, u.id);
  const [bCat] = await db.insert(s.competencyCategories).values({ orgId: B.id, code: "lead", name: "Leadership", type: "leadership" }).returning();

  // Same-organization creates succeed (the legitimate workflows still work).
  own.emp = bEmp;
  own.other = bOther;
  own.dept = await org.createDepartment(db, b, { name: "B Operations" });
  own.pos = await org.createPosition(db, b, { title: "B Lead", departmentId: own.dept.id });
  own.comp = await org.createCompetency(db, b, { categoryId: bCat.id, code: "B-JDG", name: "B Judgement" });
  own.cycle = await perf.createCycle(db, b, { name: "B cycle 2027", periodStart: "2027-01-01", periodEnd: "2027-12-31" });
  own.program = await learn.createProgram(db, b, { title: "B Foundations", programType: "course", competencyId: own.comp.id });
  own.path = await learn.createPath(db, b, { title: "B Path", programIds: [own.program.id], competencyId: own.comp.id, targetPositionId: own.pos.id });
});
afterAll(teardownDb);

describe("C-1: the 13 audited cross-organization writes", () => {
  it("1. org.createPosition — departmentId (and reportsToPositionId)", async () => {
    const ok = await org.createPosition(db, b, { title: "B Analyst", departmentId: own.dept.id, reportsToPositionId: own.pos.id });
    expect(ok.departmentId).toBe(own.dept.id);
    await expectRefused(s.positions, (g) => org.createPosition(db, b, { title: "Leak", departmentId: g ?? A.dept.id }));
    await expectRefused(s.positions, (g) => org.createPosition(db, b, { title: "Leak", reportsToPositionId: g ?? A.pos.id }));
  });

  it("2. org.createEmployee — departmentId, positionId (and managerId)", async () => {
    const ok = await org.createEmployee(db, b, { employeeNo: "B3", fullName: "B New", email: "b3@b.local", departmentId: own.dept.id, positionId: own.pos.id, managerId: own.emp.id });
    expect(ok.positionId).toBe(own.pos.id);
    await expectRefused(s.employees, (g) => org.createEmployee(db, b, { employeeNo: "B9", fullName: "Leak", email: "l1@b.local", departmentId: g ?? A.dept.id }));
    await expectRefused(s.employees, (g) => org.createEmployee(db, b, { employeeNo: "B9", fullName: "Leak", email: "l2@b.local", positionId: g ?? A.pos.id }));
    await expectRefused(s.employees, (g) => org.createEmployee(db, b, { employeeNo: "B9", fullName: "Leak", email: "l3@b.local", managerId: g ?? A.emp.id }));
  });

  it("3. org.createDepartment — parentId", async () => {
    const ok = await org.createDepartment(db, b, { name: "B Sub", parentId: own.dept.id });
    expect(ok.parentId).toBe(own.dept.id);
    await expectRefused(s.departments, (g) => org.createDepartment(db, b, { name: "Leak", parentId: g ?? A.dept.id }));
  });

  it("4. config.updateEmployee — departmentId (also positionId, managerId); record unchanged on refusal", async () => {
    const ok = await cfg.updateEmployee(db, b, own.other.id, { departmentId: own.dept.id });
    expect(ok.departmentId).toBe(own.dept.id);
    const snapshot = async () => (await db.select().from(s.employees).where(eq(s.employees.id, own.other.id)))[0];
    const before = await snapshot();
    await expectRefused(s.employees, (g) => cfg.updateEmployee(db, b, own.other.id, { departmentId: g ?? A.dept.id }));
    await expectRefused(s.employees, (g) => cfg.updateEmployee(db, b, own.other.id, { positionId: g ?? A.pos.id }));
    await expectRefused(s.employees, (g) => cfg.updateEmployee(db, b, own.other.id, { managerId: g ?? A.emp.id }));
    expect(await snapshot()).toEqual(before);
  });

  it("5. config.updatePosition — departmentId (also reportsToPositionId); record unchanged on refusal", async () => {
    const [p] = await db.insert(s.positions).values({ orgId: B.id, title: "B Spare" }).returning();
    expect((await cfg.updatePosition(db, b, p.id, { departmentId: own.dept.id })).departmentId).toBe(own.dept.id);
    const before = (await db.select().from(s.positions).where(eq(s.positions.id, p.id)))[0];
    await expectRefused(s.positions, (g) => cfg.updatePosition(db, b, p.id, { departmentId: g ?? A.dept.id }));
    await expectRefused(s.positions, (g) => cfg.updatePosition(db, b, p.id, { reportsToPositionId: g ?? A.pos.id }));
    expect((await db.select().from(s.positions).where(eq(s.positions.id, p.id)))[0]).toEqual(before);
  });

  it("6. lna.createAnalysis — departmentId (and cycleId)", async () => {
    const ok = await lna.createAnalysis(db, b, { scope: "departmental", title: "B LNA", departmentId: own.dept.id, cycleId: own.cycle.id });
    expect(ok.departmentId).toBe(own.dept.id);
    await expectRefused(s.lnaAnalyses, (g) => lna.createAnalysis(db, b, { scope: "departmental", title: "Leak LNA", departmentId: g ?? A.dept.id }));
    await expectRefused(s.lnaAnalyses, (g) => lna.createAnalysis(db, b, { scope: "organizational", title: "Leak LNA", cycleId: g ?? A.cycle.id }));
  });

  it("7. lna.addGap — competencyId", async () => {
    const a = await lna.createAnalysis(db, b, { scope: "organizational", title: "B org LNA" });
    const gap = { gapType: "skill" as const, description: "Judgement under pressure", businessImpact: 3, urgency: 3, evidenceNote: "Observed in quarterly reviews" };
    expect((await lna.addGap(db, b, a.id, { ...gap, competencyId: own.comp.id })).competencyId).toBe(own.comp.id);
    await expectRefused(s.lnaGaps, (g) => lna.addGap(db, b, a.id, { ...gap, competencyId: g ?? A.comp.id }));
  });

  it("8. performance.giveFeedback — competencyId", async () => {
    const fb = { toEmployeeId: own.other.id, type: "recognition" as const, body: "Great facilitation" };
    expect((await perf.giveFeedback(db, b, { ...fb, competencyId: own.comp.id })).competencyId).toBe(own.comp.id);
    await expectRefused(s.feedback, (g) => perf.giveFeedback(db, b, { ...fb, competencyId: g ?? A.comp.id }));
  });

  it("9. idp.addObjective — competencyId and polymorphic sourceRef", async () => {
    const plan = await idp.createIdp(db, b, { employeeId: own.other.id, title: "B plan" });
    expect((await idp.addObjective(db, b, plan.id, { title: "Grow judgement", competencyId: own.comp.id, source: "manual" })).competencyId).toBe(own.comp.id);
    await expectRefused(s.idpObjectives, (g) => idp.addObjective(db, b, plan.id, { title: "Leak", competencyId: g ?? A.comp.id, source: "manual" }));
    await expectRefused(s.idpObjectives, (g) => idp.addObjective(db, b, plan.id, { title: "Leak", source: "lna", sourceRef: g ?? A.gap!.id }));
    await expectRefused(s.idpObjectives, (g) => idp.addObjective(db, b, plan.id, { title: "Leak", source: "performance", sourceRef: g ?? A.review!.id }));
  });

  it("10. talent-intel.createReviewSession — departmentId and cycleId", async () => {
    const ok = await tint.createReviewSession(db, b, { name: "B calibration", scheduledFor: "2027-03-01", departmentId: own.dept.id, cycleId: own.cycle.id });
    expect(ok.cycleId).toBe(own.cycle.id);
    await expectRefused(s.talentReviewSessions, (g) => tint.createReviewSession(db, b, { name: "Leak", scheduledFor: "2027-03-01", departmentId: g ?? A.dept.id }));
    await expectRefused(s.talentReviewSessions, (g) => tint.createReviewSession(db, b, { name: "Leak", scheduledFor: "2027-03-01", cycleId: g ?? A.cycle.id }));
  });

  it("11. learning.createPath — targetPositionId and competencyId", async () => {
    expect(own.path.id).toBeTruthy();
    await expectRefused(s.learningPaths, (g) => learn.createPath(db, b, { title: "Leak path", programIds: [own.program.id], targetPositionId: g ?? A.pos.id }));
    await expectRefused(s.learningPaths, (g) => learn.createPath(db, b, { title: "Leak path", programIds: [own.program.id], competencyId: g ?? A.comp.id }));
  });

  it("12. learning.enroll — pathId and polymorphic sourceRef", async () => {
    const p2 = await learn.createProgram(db, b, { title: "B Program 2", programType: "course" });
    const ok = await learn.enroll(db, b, { employeeId: own.other.id, programId: own.program.id, source: "manager", pathId: own.path.id });
    expect(ok.pathId).toBe(own.path.id);
    await expectRefused(s.enrollments, (g) => learn.enroll(db, b, { employeeId: own.other.id, programId: p2.id, source: "manager", pathId: g ?? A.path.id }));
    await expectRefused(s.enrollments, (g) => learn.enroll(db, b, { employeeId: own.other.id, programId: p2.id, source: "lna", sourceRef: g ?? A.gap!.id }));
    // A source kind with no backing record accepts no reference at all.
    await expectRefused(s.enrollments, (g) => learn.enroll(db, b, { employeeId: own.other.id, programId: p2.id, source: "manager", sourceRef: g ?? A.emp.id }));
  });

  it("13. performance.createGoal — department goal departmentId", async () => {
    const top = await perf.createGoal(db, b, { cycleId: own.cycle.id, level: "organization", title: "B org goal" });
    const ok = await perf.createGoal(db, b, { cycleId: own.cycle.id, level: "department", departmentId: own.dept.id, parentGoalId: top.id, title: "B dept goal" });
    expect(ok.departmentId).toBe(own.dept.id);
    await expectRefused(s.goals, (g) => perf.createGoal(db, b, { cycleId: own.cycle.id, level: "department", departmentId: g ?? A.dept.id, parentGoalId: top.id, title: "Leak goal" }));
  });

  it("the read-side leak is gone: org B's directory shows no org A names", async () => {
    const list = await org.listEmployees(db, b);
    const text = JSON.stringify(list);
    expect(text).not.toContain(A.dept.name);
    expect(text).not.toContain(A.pos.title);
  });
});

describe("C-1: additional cross-organization references found during remediation", () => {
  it("org-wide roles cannot act on another organization's employee (assertEmployeeAccess)", async () => {
    const notFound = { status: 404, error: "not_found" };
    await expectRefused(s.idps, (g) => idp.createIdp(db, b, { employeeId: g ?? A.emp.id, title: "Leak plan" }), notFound);
    await expectRefused(s.enrollments, (g) => learn.enroll(db, b, { employeeId: g ?? A.emp.id, programId: own.program.id, source: "manager" }), notFound);
    await expectRefused(s.enrollments, (g) => learn.enrollPath(db, b, own.path.id, { employeeId: g ?? A.emp.id, source: "manager" }), notFound);
    await expectRefused(
      s.improvementPlans,
      (g) =>
        perf.createImprovementPlan(db, b, {
          employeeId: g ?? A.emp.id,
          reason: "Cross-tenant attempt with sufficient length",
          startDate: "2027-01-01",
          endDate: "2027-03-01",
          objectives: [{ objective: "Objective", successCriteria: "Measurable criteria", dueDate: "2027-02-01" }],
        }),
      notFound
    );
    await expectRefused(s.talentPoolMembers, async (g) => {
      const [pool] = await db.insert(s.talentPools).values({ orgId: B.id, name: `B pool ${randomUUID()}`, eligibleBoxes: [9] }).returning();
      return talent.nominateToPool(db, b, pool.id, { employeeId: g ?? A.emp.id, justification: "Cross-tenant attempt" });
    }, notFound);
  });

  it("org.setPositionRequirements — competencyIds; requirements unchanged on refusal", async () => {
    await org.setPositionRequirements(db, b, own.pos.id, { requirements: [{ competencyId: own.comp.id, requiredLevel: 3 }] });
    await expectRefused(s.positionCompetencies, (g) => org.setPositionRequirements(db, b, own.pos.id, { requirements: [{ competencyId: g ?? A.comp.id, requiredLevel: 3 }] }));
    const rows = await db.select().from(s.positionCompetencies).where(eq(s.positionCompetencies.positionId, own.pos.id));
    expect(rows.map((r) => r.competencyId)).toEqual([own.comp.id]);
  });

  it("learning.updateProgram — competencyId; program unchanged on refusal", async () => {
    const before = (await db.select().from(s.learningPrograms).where(eq(s.learningPrograms.id, own.program.id)))[0];
    await expectRefused(s.learningPrograms, (g) => learn.updateProgram(db, b, own.program.id, { competencyId: g ?? A.comp.id }));
    expect((await db.select().from(s.learningPrograms).where(eq(s.learningPrograms.id, own.program.id)))[0]).toEqual(before);
  });

  it("idp.addAction — learningProgramId and ownerEmployeeId", async () => {
    const [plan] = await db.select().from(s.idps).where(and(eq(s.idps.orgId, B.id), eq(s.idps.employeeId, own.other.id)));
    const [objective] = await db.select().from(s.idpObjectives).where(eq(s.idpObjectives.idpId, plan.id));
    const action = {
      objectiveId: objective.id,
      title: "Lead a pilot",
      description: "Run the pilot end to end",
      method: "formal_learning" as const,
      startDate: "2027-01-01",
      dueDate: "2027-06-01",
      successCriteria: "Pilot delivered",
    };
    expect((await idp.addAction(db, b, plan.id, { ...action, learningProgramId: own.program.id })).learningProgramId).toBe(own.program.id);
    await expectRefused(s.developmentActions, (g) => idp.addAction(db, b, plan.id, { ...action, learningProgramId: g ?? A.program.id }));
    await expectRefused(s.developmentActions, (g) => idp.addAction(db, b, plan.id, { ...action, ownerEmployeeId: g ?? A.emp.id }), { status: 422, error: "invalid_reference" });
  });

  it("over HTTP: the API answers a foreign reference with the generic invalid_reference body", async () => {
    const session = await login(db, "admin@b.local", PASSWORD);
    const base = "http://talyx.test";
    const post = (body: unknown) =>
      new Request(`${base}/api/v1/departments`, {
        method: "POST",
        headers: { host: "talyx.test", origin: base, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const before = await count(s.departments);
    const res = await dispatch(db, post({ name: "Leak via HTTP", parentId: A.dept.id }), ["departments"], session!.token);
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body).toEqual({ error: "invalid_reference", message: "A referenced record does not exist." });
    expect(await count(s.departments)).toBe(before);
    const ghost = await dispatch(db, post({ name: "Ghost", parentId: randomUUID() }), ["departments"], session!.token);
    expect(await ghost.json()).toEqual(body);
  });
});
