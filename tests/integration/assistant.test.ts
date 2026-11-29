// Priority 5: the assistant loop with a scripted model (no network, no tokens).
// What is tested is TALYX's side of the contract: which tools each role is
// offered, that tools run under the caller's permissions, that unsourced
// statements are removed, that sensitive recommendations require human review,
// and the refusal / invalid-output / not-configured paths.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import type { DB } from "@/db/client";
import * as s from "@/db/schema";
import { AppError } from "@/server/errors";
import { askAssistant, askAssistantAudited, type AiConfig, type CreateMessage } from "@/server/ai/assistant";
import { as, EMAIL, setupDb, teardownDb } from "../setup-db";

let db: DB;
const config: AiConfig = { apiKey: "test", model: "claude-opus-5-5", effort: "medium", maxIterations: 6 };

type Step = (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Partial<Anthropic.Beta.BetaMessage>;

/** A fake model that plays the given steps in order and records every request. */
function scripted(steps: Step[]) {
  const calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const create: CreateMessage = async (params) => {
    calls.push(structuredClone(params));
    const step = steps[calls.length - 1];
    if (!step) throw new Error("unexpected extra model call");
    return { id: `msg_${calls.length}`, type: "message", role: "assistant", model: params.model, stop_reason: "end_turn", content: [], ...step(params) } as Anthropic.Beta.BetaMessage;
  };
  return { create, calls };
}
const toolUse = (name: string, input: Record<string, unknown>, id = "tu_1"): Step => () => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id, name, input } as Anthropic.Beta.BetaToolUseBlock],
});
const final = (answer: unknown): Step => () => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answer), citations: null } as Anthropic.Beta.BetaTextBlock] });
const toolNames = (p: Anthropic.Beta.MessageCreateParamsNonStreaming) => (p.tools ?? []).map((t) => (t as { name: string }).name).sort();
const lastToolResult = (p: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
  const last = p.messages.at(-1)!;
  return (last.content as Anthropic.Beta.BetaToolResultBlockParam[])[0];
};

beforeAll(async () => {
  db = await setupDb();
});
afterAll(teardownDb);

describe("assistant loop", () => {
  it("answers from tool data, verifies citations and enforces human review", async () => {
    const hr = await as(db, EMAIL.hr);
    const fake = scripted([
      toolUse("critical_positions_succession", { only_without_ready_now: true }),
      (p) => {
        const result = JSON.parse(lastToolResult(p).content as string);
        const ids = result.positions.map((x: { source: string }) => x.source);
        return final({
          summary: "Four critical positions have no ready-now successor.",
          data: [
            { statement: "Lead Engineer has no successor at all.", sources: [ids[0]] },
            { statement: "A fabricated statement.", sources: ["S99"] },
          ],
          inferences: [{ statement: "Technical roles are the thinnest.", sources: [ids[0], "S42"] }],
          recommendations: [{ statement: "Nominate a successor for Lead Engineer.", sources: [ids[0]], requires_human_review: false }],
          limitations: [],
        })(p);
      },
    ]);
    const res = await askAssistant(db, hr, { question: "Which critical positions have no ready successors?" }, { create: fake.create, config });

    // The request: current model, server-side fallbacks, structured output, only permitted tools.
    const req = fake.calls[0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.betas).toContain("server-side-fallback-2026-07-01");
    expect(req.fallbacks).toBe("default");
    expect(req.output_config?.format?.type).toBe("json_schema");
    expect(toolNames(req)).toContain("critical_positions_succession");

    // The tool ran with HR's scope and returned real records.
    const toolOutput = JSON.parse(lastToolResult(fake.calls[1]).content as string);
    expect(toolOutput.positions.length).toBe(4);

    expect(res.notice).toBeNull();
    expect(res.answer!.data).toHaveLength(1);
    expect(res.removedUnsourced).toBe(1);
    expect(res.answer!.inferences[0].sources).toHaveLength(1); // S42 dropped
    expect(res.answer!.recommendations[0].requires_human_review).toBe(true); // forced: succession data
    expect(res.answer!.limitations.join(" ")).toMatch(/removed/);
    expect(res.sources.every((x) => x.href.startsWith("/"))).toBe(true);
  });

  it("offers employees no talent or succession tools and refuses calls to them", async () => {
    const reem = await as(db, EMAIL.sup1);
    const fake = scripted([toolUse("critical_positions_succession", { only_without_ready_now: false }), final({ summary: "Not available to you.", data: [], inferences: [], recommendations: [], limitations: ["Succession data is not available to your role."] })]);
    const res = await askAssistant(db, reem, { question: "Who will replace my manager?" }, { create: fake.create, config });
    const names = toolNames(fake.calls[0]);
    expect(names).not.toContain("critical_positions_succession");
    expect(names).not.toContain("talent_pool_succession_risk");
    expect(names).not.toContain("high_performers_with_development_needs");
    expect(lastToolResult(fake.calls[1]).is_error).toBe(true);
    expect(res.toolCalls).toEqual([{ name: "critical_positions_succession", ok: false }]);
  });

  it("scopes aggregate tools to a manager's reporting line", async () => {
    const layla = await as(db, EMAIL.vpops);
    const fake = scripted([toolUse("department_competency_gaps", { department: null }), final({ summary: "ok", data: [], inferences: [], recommendations: [], limitations: [] })]);
    await askAssistant(db, layla, { question: "Which departments have the largest competency gaps?" }, { create: fake.create, config });
    const out = JSON.parse(lastToolResult(fake.calls[1]).content as string);
    expect(out.scope).toBe("your reporting line");
    expect(out.departments.map((d: { department: string }) => d.department)).toEqual(["Operations"]);
  });

  it("finds high performers with leadership gaps from finalized reviews", async () => {
    const hr = await as(db, EMAIL.hr);
    const fake = scripted([toolUse("high_performers_with_development_needs", { competency_category: "leadership" }), final({ summary: "ok", data: [], inferences: [], recommendations: [], limitations: [] })]);
    await askAssistant(db, hr, { question: "Which employees have high performance but leadership development needs?" }, { create: fake.create, config });
    const out = JSON.parse(lastToolResult(fake.calls[1]).content as string);
    const names = out.employees.map((e: { employee: string }) => e.employee);
    expect(names).toContain("Khalid Mansour");
    expect(out.employees.every((e: { gaps: { category: string }[] }) => e.gaps.every((g) => g.category === "leadership"))).toBe(true);
  });

  it("handles refusals, invalid output and earlier turns", async () => {
    const hr = await as(db, EMAIL.hr);
    const refused = scripted([() => ({ stop_reason: "refusal", content: [] })]);
    expect((await askAssistant(db, hr, { question: "Something declined" }, { create: refused.create, config })).notice).toBe("refused");
    const bad = scripted([() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "not json", citations: null } as Anthropic.Beta.BetaTextBlock] })]);
    expect((await askAssistant(db, hr, { question: "Anything" }, { create: bad.create, config })).notice).toBe("invalid_output");
    const withHistory = scripted([final({ summary: "ok", data: [], inferences: [], recommendations: [], limitations: [] })]);
    await askAssistant(db, hr, { question: "And for finance?", history: [{ question: "Coverage?", summary: "Twenty percent." }] }, { create: withHistory.create, config });
    expect(withHistory.calls[0].messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("reports when no provider is configured, and rate-limits questions", async () => {
    const hr = await as(db, EMAIL.hr);
    const err = await askAssistant(db, hr, { question: "Anything" }, { config: { ...config, apiKey: null } }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(503);
    process.env.TALYX_AI_HOURLY_LIMIT = "2";
    await db.insert(s.auditLogs).values([1, 2].map(() => ({ orgId: hr.orgId, actorUserId: hr.userId, action: "ai.ask", entityType: "assistant" })));
    const limited = await askAssistantAudited(db, hr, { question: "Anything" }).catch((e) => e);
    expect(limited.status).toBe(429);
    delete process.env.TALYX_AI_HOURLY_LIMIT;
  });
});
