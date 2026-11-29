// Priority 3: learning workflows and their links to IDP, LNA, competencies and succession.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { DomainError } from "@/domain/performance";
import * as learn from "@/server/services/learning";
import * as lna from "@/server/services/lna";
import * as idp from "@/server/services/idp";
import { as, EMAIL, employeeByNo, setupDb, teardownDb } from "../setup-db";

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
const program = async (title: string) => (await db.select().from(s.learningPrograms).where(eq(s.learningPrograms.title, title)))[0];

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("learning ↔ IDP", () => {
  it("completing an IDP-linked enrollment completed the IDP action with evidence", async () => {
    const khalid = await as(db, EMAIL.opsmgr);
    const list = await learn.listEnrollments(db, khalid, khalid.employeeId!);
    const lead = list.find((e) => e.programTitle === "Leading Through Others")!;
    expect(lead.status).toBe("completed");
    expect(lead.source).toBe("idp");
    const [action] = await db.select().from(s.developmentActions).where(eq(s.developmentActions.id, lead.devActionId!));
    expect(action.status).toBe("completed");
    expect(action.completionEvidence).toMatch(/Leading Through Others/);
  });

  it("measures effectiveness from evaluations and competency re-assessment", async () => {
    const hr = await as(db, EMAIL.hr);
    const eff = await learn.programEffectiveness(db, hr, (await program("Leading Through Others")).id);
    expect(eff.reaction).toEqual({ mean: 4, n: 1 });
    expect(eff.learningGain).toEqual({ mean: 29, n: 1 });
    expect(eff.competencyUplift).toEqual({ mean: 1, n: 1 }); // 2 → 3 after the level-3 review
  });
});

describe("enrollment rules", () => {
  it("refuses duplicates, closed programs and enrollments outside the reporting line", async () => {
    const khalid = await as(db, EMAIL.opsmgr);
    const reem = await employeeByNo(db, "E004");
    const lean = await program("Lean Operations Practitioner");
    expect(await status(learn.enroll(db, khalid, { employeeId: reem.id, programId: lean.id, source: "manager" }))).toBe(409);
    const mo = await employeeByNo(db, "E008");
    expect(await status(learn.enroll(db, khalid, { employeeId: mo.id, programId: lean.id, source: "manager" }))).toBe(403);
    const hr = await as(db, EMAIL.hr);
    await learn.updateProgram(db, hr, (await program("Finance for Non-Finance Leaders")).id, { isActive: false });
    expect(await status(learn.enroll(db, hr, { employeeId: reem.id, programId: (await program("Finance for Non-Finance Leaders")).id, source: "manager" }))).toBe(409);
  });

  it("enforces capacity", async () => {
    const hr = await as(db, EMAIL.hr);
    const p = await learn.createProgram(db, hr, { title: "Small cohort", programType: "workshop", capacity: 1 });
    const a = await employeeByNo(db, "E004");
    const b = await employeeByNo(db, "E005");
    await learn.enroll(db, hr, { employeeId: a.id, programId: p.id, source: "manager" });
    expect(await status(learn.enroll(db, hr, { employeeId: b.id, programId: p.id, source: "manager" }))).toBe(409);
  });

  it("enrolls a whole path, skipping programs already taken", async () => {
    const hr = await as(db, EMAIL.hr);
    const [path] = await learn.listPaths(db, hr);
    const omar = await employeeByNo(db, "E005");
    const r = await learn.enrollPath(db, hr, path.id, { employeeId: omar.id, source: "manager" });
    expect(r.enrolled).toBe(2); // Omar is already in the analytics program
  });
});

describe("evaluation permissions", () => {
  it("lets only the learner rate reaction and only the manager line or HR assess behaviour", async () => {
    const maha = await as(db, "maha.al.shehri@demo.talyx.local");
    const [enr] = await learn.listEnrollments(db, maha, maha.employeeId!);
    expect(enr.status).toBe("completed");
    expect(await status(learn.evaluate(db, maha, enr.id, { level: 3, rating: 5, comment: "I did great on the job" }))).toBe(403);
    const khalid = await as(db, EMAIL.opsmgr);
    expect(await status(learn.evaluate(db, khalid, enr.id, { level: 1, rating: 5 }))).toBe(403);
    expect(await status(learn.evaluate(db, khalid, enr.id, { level: 2, preScore: 10, postScore: 90 }))).toBe(403);
  });

  it("refuses evaluation before completion", async () => {
    const reem = await as(db, EMAIL.sup1);
    const enr = (await learn.listEnrollments(db, reem, reem.employeeId!)).find((e) => e.programTitle === "Lean Operations Practitioner")!;
    expect(enr.status).toBe("in_progress");
    expect(await status(learn.evaluate(db, reem, enr.id, { level: 1, rating: 4 }))).toBe(409);
  });

  it("does not let learners self-confirm manual completion", async () => {
    const hr = await as(db, EMAIL.hr);
    const p = await learn.createProgram(db, hr, { title: "Reading list", programType: "elearning" });
    const reem = await as(db, EMAIL.sup1);
    const e = await learn.enroll(db, reem, { employeeId: reem.employeeId!, programId: p.id, source: "self" });
    expect(await status(learn.completeEnrollment(db, reem, e.id, { note: "I read it all, honestly" }))).toBe(403);
    const khalid = await as(db, EMAIL.opsmgr);
    expect(await status(learn.completeEnrollment(db, khalid, e.id, { note: "Discussed takeaways in 1:1" }))).toBe(200);
  });
});

describe("recommendations and analytics", () => {
  it("recommends programs for gaps and marks barrier-caused gaps as not indicated", async () => {
    const hr = await as(db, EMAIL.hr);
    const omar = await employeeByNo(db, "E005");
    const recs = await learn.recommendLearning(db, hr, omar.id);
    const lead = recs.find((r) => r.program.title === "Operations Leadership Academy")!;
    expect(lead.suitability).toBe("unknown");
    // Programs already taken (Lean, via the path) are not recommended again.
    expect(recs.some((r) => r.program.title === "Lean Operations Practitioner")).toBe(false);
    // Document an organizational cause for the leadership gap: training becomes "not indicated".
    const a = await lna.createAnalysis(db, hr, { scope: "individual", title: "Omar leadership gap", employeeId: omar.id });
    const gaps = await lna.generateGaps(db, hr, a.id);
    const gap = gaps.find((g) => g.description.startsWith("People Leadership"))!;
    await lna.addRootCause(db, hr, gap.id, { category: "organizational", confidence: 0.8, evidence: "Night supervisors have no decision rights under the current policy." });
    const after = await learn.recommendLearning(db, hr, omar.id);
    expect(after.find((r) => r.program.title === "Operations Leadership Academy")?.suitability).toBe("not_indicated");
  });

  it("includes succession-target gaps only for viewers allowed to see succession", async () => {
    const hr = await as(db, EMAIL.hr);
    const khalid = await as(db, EMAIL.opsmgr);
    const strat = (await db.select().from(s.competencies).where(eq(s.competencies.code, "STRAT")))[0];
    await learn.createProgram(db, hr, { title: "Strategy for operations leaders", programType: "course", competencyId: strat.id });
    const asHr = await learn.recommendLearning(db, hr, khalid.employeeId!);
    const asSelf = await learn.recommendLearning(db, khalid, khalid.employeeId!);
    expect(asHr.some((r) => r.gap.origin === "succession")).toBe(true);
    expect(asSelf.some((r) => r.gap.origin === "succession")).toBe(false);
  });

  it("scopes analytics to the caller and blocks employees", async () => {
    const hr = await as(db, EMAIL.hr);
    const layla = await as(db, EMAIL.vpops);
    const reem = await as(db, EMAIL.sup1);
    const org = await learn.learningAnalytics(db, hr);
    const team = await learn.learningAnalytics(db, layla);
    expect(org.headcount).toBeGreaterThan(team.headcount);
    expect(team.participants).toBeGreaterThan(0);
    expect(await status(learn.learningAnalytics(db, reem))).toBe(403);
  });

  it("LNA priorities point at catalogue programs", async () => {
    const hr = await as(db, EMAIL.hr);
    const pri = await lna.learningPriorities(db, hr);
    const lead = pri.find((p) => p.competencyName === "People Leadership");
    expect(lead?.programs.map((p) => p.title)).toEqual(expect.arrayContaining(["Leading Through Others"]));
  });

  it("an IDP action can be delivered through an enrollment created from the plan", async () => {
    const reem = await as(db, EMAIL.sup1);
    const plan = await idp.createIdp(db, reem, { employeeId: reem.employeeId!, title: "Reem learning plan" });
    const obj = await idp.addObjective(db, reem, plan.id, { title: "Data skills", source: "skill_gap" });
    const data = await program("Applied Analytics for Managers");
    const act = await idp.addAction(db, reem, plan.id, { objectiveId: obj.id, title: "Analytics course", description: "Complete the course", method: "formal_learning", learningProgramId: data.id, startDate: "2026-12-01", dueDate: "2027-02-28", successCriteria: "Builds the weekly capacity model unaided." });
    const e = await learn.enroll(db, reem, { employeeId: reem.employeeId!, programId: data.id, source: "idp", devActionId: act.id });
    const [linked] = await db.select().from(s.developmentActions).where(eq(s.developmentActions.id, act.id));
    expect(linked.status).toBe("in_progress");
    for (const a of (await learn.listEnrollments(db, reem, reem.employeeId!)).find((x) => x.id === e.id)!.activities) {
      await learn.completeActivity(db, reem, e.id, { activityId: a.id });
    }
    const [done] = await db.select().from(s.developmentActions).where(eq(s.developmentActions.id, act.id));
    expect(done.status).toBe("completed");
  });
});
