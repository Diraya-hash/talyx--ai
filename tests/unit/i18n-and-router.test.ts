import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { ar } from "@/lib/i18n/ar";
import { en } from "@/lib/i18n/en";
import { fmt } from "@/lib/i18n";
import { matchRoute, routes } from "@/server/api/router";
import { PERMISSIONS } from "@/server/rbac";

function keys(o: unknown, prefix = ""): string[] {
  if (typeof o !== "object" || o === null) return [prefix];
  return Object.entries(o).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}
function values(o: unknown): string[] {
  if (typeof o === "string") return [o];
  if (typeof o !== "object" || o === null) return [];
  return Object.values(o).flatMap(values);
}
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("bilingual support", () => {
  it("Arabic and English dictionaries have identical keys", () => {
    expect(keys(ar).sort()).toEqual(keys(en).sort());
  });

  it("every Arabic string is translated and avoids the middle dot", () => {
    for (const v of values(ar)) {
      expect(v.trim().length).toBeGreaterThan(0);
      expect(v).not.toContain("·");
    }
  });

  it("placeholders match between languages", () => {
    const enMap = new Map(keys(en).map((k) => [k, k.split(".").reduce<any>((o, p) => o[p], en)]));
    for (const [k, v] of enMap) {
      const arV: string = k.split(".").reduce<any>((o, p) => o[p], ar);
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(ph(arV), k).toEqual(ph(v));
    }
  });

  it("interpolates placeholders", () => {
    expect(fmt("{a} of {b}", { a: 1, b: 2 })).toBe("1 of 2");
    expect(fmt("{missing}", {})).toBe("{missing}");
  });

  it("uses logical (RTL-safe) spacing and positioning classes in components", () => {
    const physical = /(?<=[\s"'`])(ml|mr|pl|pr)-\d|(?<=[\s"'`])-?(left|right)-\d|(?<=[\s"'`])text-(left|right)(?=[\s"'`])|(?<=[\s"'`])border-[lr](?=[\s"'`])/;
    const offenders = [...walk("app"), ...walk("components")].filter((f) => physical.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("API router", () => {
  const id = "3f1d0c8e-8a5b-4c1e-9d2f-1a2b3c4d5e6f";

  it("matches static routes over parameterised ones", () => {
    expect(matchRoute("GET", ["lna", "priorities"])?.route.pattern).toBe("lna/priorities");
    expect(matchRoute("GET", ["lna", id])?.route.pattern).toBe("lna/:id");
  });

  it("rejects non-UUID parameters and unknown methods", () => {
    expect(matchRoute("GET", ["lna", "not-a-uuid"])).toBeNull();
    expect(matchRoute("PATCH", ["cycles"])).toBeNull();
  });

  it("has no duplicate method+pattern entries", () => {
    const seen = new Set(routes.map((r) => `${r.method} ${r.pattern}`));
    expect(seen.size).toBe(routes.length);
  });
});

describe("permission matrix", () => {
  it("keeps sensitive decisions away from managers and employees", () => {
    for (const p of ["talent.decide", "succession.view", "succession.decide", "review.calibrate", "lna.approve", "audit.view", "pool.manage"] as const) {
      expect(PERMISSIONS[p]).not.toContain("employee");
      expect(PERMISSIONS[p]).not.toContain("manager");
    }
    expect(PERMISSIONS["org.configure"]).toEqual(["admin"]);
  });
});

describe("error logging redaction", () => {
  it("drops SQL parameters from database errors", async () => {
    const { redactForLog } = await import("@/server/errors");
    const err = Object.assign(new Error('Failed query: insert into "users" ... params: secret@x.local,scrypt:16384:SECRETHASH'), {
      cause: { code: "23502", message: 'null value in column "display_name"' },
    });
    const out = JSON.stringify(redactForLog(err));
    expect(out).not.toContain("SECRETHASH");
    expect(out).not.toContain("secret@x.local");
    expect(out).toContain("23502");
  });
});
