// Priority 4: every report runs on persisted records, respects permissions and
// scope, labels demo data, and exports to CSV.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { REPORT_KEYS, reportCatalog, runReport, toCsv } from "@/server/services/reports";
import { as, EMAIL, setupDb, teardownDb } from "../setup-db";

let db: DB;

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("report catalogue", () => {
  it("offers every report to HR and runs each one without error", async () => {
    const hr = await as(db, EMAIL.hr);
    expect(reportCatalog(hr).map((r) => r.key).sort()).toEqual([...REPORT_KEYS].sort());
    for (const key of REPORT_KEYS) {
      const r = await runReport(db, hr, key);
      expect(r.demo, key).toBe(true);
      expect(r.scope).toBe("organization");
      for (const row of r.rows) for (const c of r.columns) expect(c.key in row, `${key}.${c.key}`).toBe(true);
    }
  });

  it("limits managers to their reports and scope, and employees to none", async () => {
    const layla = await as(db, EMAIL.vpops);
    const keys = reportCatalog(layla).map((r) => r.key);
    expect(keys).toContain("review_completion");
    expect(keys).not.toContain("vacancy_risk");
    expect(keys).not.toContain("capability_gaps");
    await expect(runReport(db, layla, "vacancy_risk")).rejects.toBeInstanceOf(AppError);
    const team = await runReport(db, layla, "review_completion");
    expect(team.scope).toBe("team");
    const total = team.rows.reduce((n, r) => n + Number(r.reviews), 0);
    expect(total).toBe(5); // Layla and her four-person reporting line
    expect(reportCatalog(await as(db, EMAIL.sup1))).toEqual([]);
  });
});

describe("report figures match the records", () => {
  it("performance distribution uses the latest cycle with final ratings", async () => {
    const hr = await as(db, EMAIL.hr);
    const r = await runReport(db, hr, "performance_distribution");
    expect(r.rows[0].cycle).toBe("FY2025 Annual Review");
    expect(r.rows.reduce((n, x) => n + Number(x.count), 0)).toBe(14);
  });

  it("succession reports agree with each other", async () => {
    const hr = await as(db, EMAIL.hr);
    const coverage = await runReport(db, hr, "critical_coverage");
    const none = await runReport(db, hr, "positions_without_successors");
    expect(coverage.rows.length).toBe(5);
    expect(none.rows.some((r) => typeof r.position === "object" && r.position?.en === "Lead Engineer")).toBe(true);
    expect(none.summary.find((x) => x.key === "criticalWithout")?.value).toBe(1);
  });

  it("LNA reports count root causes and unaddressed interventions", async () => {
    const hr = await as(db, EMAIL.hr);
    const causes = await runReport(db, hr, "root_cause_distribution");
    const total = (await db.select().from(s.lnaRootCauses)).length;
    expect(causes.summary.find((x) => x.key === "causes")?.value).toBe(total);
    const ivs = await runReport(db, hr, "intervention_recommendations");
    const proposed = (await db.select().from(s.lnaInterventions).where(eq(s.lnaInterventions.status, "proposed"))).length;
    expect(ivs.summary.find((x) => x.key === "unaddressed")?.value).toBe(proposed);
  });

  it("labels live tenants as live data", async () => {
    const hr = await as(db, EMAIL.hr);
    await db.update(s.organizations).set({ isDemo: false }).where(eq(s.organizations.id, hr.orgId));
    expect((await runReport(db, hr, "ninebox_distribution")).demo).toBe(false);
    await db.update(s.organizations).set({ isDemo: true }).where(eq(s.organizations.id, hr.orgId));
  });
});

describe("CSV export", () => {
  it("exports a header, bilingual names and the data label", async () => {
    const hr = await as(db, EMAIL.hr);
    const csv = toCsv(await runReport(db, hr, "critical_coverage"));
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/DEMONSTRATION DATA/);
    expect(lines[1]).toBe("position,position_ar,criticality,readyNow,pipeline,pending,emergency,emergency_ar");
    expect(lines.slice(2).some((l) => l.includes("الرئيس التنفيذي"))).toBe(true);
  });
});
