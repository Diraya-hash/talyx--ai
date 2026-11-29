// Priority 2: talent review sessions, evidence, segmentation, critical talent,
// careers and mobility, pipeline analytics.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { DomainError } from "@/domain/performance";
import * as talent from "@/server/services/talent";
import * as tint from "@/server/services/talent-intel";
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
const ratings = { learning_agility: 4, drive: 4, adaptability: 4, enterprise_view: 4 };
const evidence = Object.fromEntries(Object.keys(ratings).map((k) => [k, `Observed consistently across 2026 for ${k}.`]));

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("potential evidence", () => {
  it("refuses a potential rating without written evidence", async () => {
    const layla = await as(db, EMAIL.vpops);
    const reem = await employeeByNo(db, "E004");
    const base = { employeeId: reem.id, criteriaRatings: ratings, flightRisk: "low", impactOfLoss: "medium", rationale: "Second assessment after the Lean programme and Site 2 results." };
    expect(await status(talent.submitTalentAssessment(db, layla, base))).toBe(422);
    expect(await status(talent.submitTalentAssessment(db, layla, { ...base, criteriaEvidence: { ...evidence, drive: "ok" } }))).toBe(422);
    expect(await status(talent.submitTalentAssessment(db, layla, { ...base, criteriaEvidence: evidence }))).toBe(200);
  });
});

describe("talent review sessions", () => {
  it("decides inside an in-progress session and cannot close with open assessments", async () => {
    const hr = await as(db, EMAIL.hr);
    const admin = await as(db, EMAIL.admin);
    const [seeded] = await tint.listReviewSessions(db, hr);
    expect(seeded.status).toBe("in_progress");
    expect(seeded.decisions.length).toBe(8);
    expect(seeded.decisions.every((d) => d.movement === "new")).toBe(true);
    // Sara (seed) and Reem (previous test) are still open.
    expect(seeded.queue.length).toBe(2);
    expect(await status(tint.advanceReviewSession(db, hr, seeded.id, {}))).toBe(409);
    const planned = await tint.createReviewSession(db, hr, { name: "Q3 people review", scheduledFor: "2026-09-01" });
    expect(await status(talent.decideTalentAssessment(db, admin, seeded.queue[0].id, { decision: "approved", note: "Agreed by panel", sessionId: planned.id }))).toBe(409);
    for (const q of seeded.queue) {
      const decider = q.assessedBy === admin.userId ? hr : admin;
      await talent.decideTalentAssessment(db, decider, q.id, { decision: "approved", note: "Agreed by the review panel.", sessionId: seeded.id });
    }
    await tint.advanceReviewSession(db, hr, seeded.id, {});
    const [after] = (await tint.listReviewSessions(db, hr)).filter((x) => x.id === seeded.id);
    expect(after.status).toBe("closed");
    // Reem's second approved assessment shows its movement against the first.
    const reemMove = after.decisions.find((d) => d.fullName === "Reem Al-Qahtani" && d.createdAt > seeded.decisions[0].createdAt);
    expect(["up", "down", "same"]).toContain(reemMove?.movement);
  });

  it("keeps the full assessment history with movement", async () => {
    const hr = await as(db, EMAIL.hr);
    const reem = await employeeByNo(db, "E004");
    const hist = await talent.talentHistory(db, hr, reem.id);
    expect(hist.length).toBe(2);
    expect(hist[1].movement).toBe("new");
    expect(hist[0].movement).not.toBeNull();
  });
});

describe("segmentation and critical talent", () => {
  it("segments approved assessments and hides the data from employees", async () => {
    const hr = await as(db, EMAIL.hr);
    const seg = await tint.talentSegmentation(db, hr);
    expect(seg.assessed).toBe(9); // 8 seeded + Sara; Reem's second assessment is the same person
    expect(seg.segments.top_talent).toBeGreaterThan(0);
    expect(seg.boxes.reduce((a, b) => a + b.count, 0)).toBe(seg.assessed);
    expect(await status(tint.talentSegmentation(db, await as(db, EMAIL.sup1)))).toBe(403);
  });

  it("flags critical talent with retention risk and role cover", async () => {
    const hr = await as(db, EMAIL.hr);
    const list = await tint.criticalTalent(db, hr);
    const mo = list.find((c) => c.fullName === "Mohammed Al-Saud")!;
    expect(mo.retentionRisk).toBe("high");
    expect(mo.readyNowCover).toBe(0);
    expect(list[0].retentionRisk).toBe("high");
  });
});

describe("careers and mobility", () => {
  it("manages career paths and shows readiness for the next role", async () => {
    const hr = await as(db, EMAIL.hr);
    const reem = await employeeByNo(db, "E004");
    const ops = await employeeByNo(db, "E003");
    expect(await status(tint.createCareerPath(db, hr, { fromPositionId: reem.positionId!, toPositionId: ops.positionId! }))).toBe(409);
    const options = await tint.careerOptions(db, hr, reem.id);
    expect(options[0].position.title).toBe("Operations Manager");
    expect(options[0].fit).not.toBeNull();
    expect(options[0].gaps.length).toBeGreaterThan(0);
  });

  it("records a move atomically and links the succession plan it fills", async () => {
    const hr = await as(db, EMAIL.hr);
    const khalid = await employeeByNo(db, "E003");
    const vp = await employeeByNo(db, "E002");
    expect(await status(tint.recordMove(db, await as(db, EMAIL.vpops), { employeeId: khalid.id, toPositionId: vp.positionId!, moveType: "promotion", effectiveDate: "2026-11-01", notes: "Manager attempt to promote" }))).toBe(403);
    const move = await tint.recordMove(db, hr, { employeeId: khalid.id, toPositionId: vp.positionId!, moveType: "promotion", effectiveDate: "2026-11-01", notes: "Appointed VP Operations, second site." });
    expect(move.nominationId).not.toBeNull();
    const [after] = await db.select().from(s.employees).where(eq(s.employees.id, khalid.id));
    expect(after.positionId).toBe(vp.positionId);
    const stats = await tint.mobilityAnalytics(db, hr, "2026-01-01");
    expect(stats.byType.promotion).toBe(1);
    expect(stats.successionHitRate).toBe(100);
    expect((await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "talent.move"))).length).toBe(1);
  });
});

describe("pipeline analytics", () => {
  it("scores talent pool succession risk and restricts it to succession viewers", async () => {
    const hr = await as(db, EMAIL.hr);
    const pools = await tint.poolPipeline(db, hr);
    expect(pools.length).toBe(3);
    expect(pools[0].score).toBeGreaterThanOrEqual(pools[pools.length - 1].score);
    const emerging = pools.find((p) => p.pool.name === "Emerging Talent")!;
    expect(emerging.score).toBe(100); // empty pool
    expect(await status(tint.poolPipeline(db, await as(db, EMAIL.vpops)))).toBe(403);
    const positions = await tint.positionPipeline(db, hr);
    expect(positions.length).toBe(5);
  });
});
