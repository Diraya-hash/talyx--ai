"use client";

import * as React from "react";
import Link from "next/link";
import { Send, ShieldAlert, Sparkles } from "lucide-react";
import { useT } from "@/components/role-provider";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ErrorBox, Textarea, useApi } from "@/components/ui/form";
import { fmt } from "@/lib/i18n";
import type { AssistantResult } from "@/server/ai/assistant";

type Turn = { question: string; result: AssistantResult };

export function AssistantChat({ enabled }: { enabled: boolean }) {
  const t = useT();
  const ta = t.ai;
  const { call, pending, error } = useApi();
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [question, setQuestion] = React.useState("");

  async function ask(q: string) {
    const text = q.trim();
    if (!text) return;
    const history = turns.filter((x) => x.result.answer).slice(-6).map((x) => ({ question: x.question, summary: x.result.answer!.summary }));
    const result = await call<AssistantResult>("POST", "assistant/ask", { question: text, history });
    if (result) {
      setTurns((prev) => [...prev, { question: text, result }]);
      setQuestion("");
    }
  }

  if (!enabled) {
    return (
      <Card>
        <CardContent className="flex items-start gap-2 text-[13px] text-fg-muted" data-testid="ai-not-configured">
          <ShieldAlert className="h-4 w-4 mt-0.5 text-warning-fg shrink-0" strokeWidth={2} />
          {ta.notConfigured}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <p className="text-[12px] text-fg-subtle">{ta.disclaimer}</p>

      {turns.length === 0 && (
        <div>
          <div className="mb-2 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{ta.suggestions}</div>
          <div className="flex flex-wrap gap-2">
            {ta.examples.map((q) => (
              <button
                key={q}
                type="button"
                disabled={pending}
                onClick={() => ask(q)}
                className="rounded-lg border border-bg-border bg-bg-surface px-3 py-1.5 text-start text-[12px] text-fg-muted hover:border-accent/40 hover:text-fg disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {turns.map((turn, i) => (
        <div key={i} className="space-y-2" data-testid="ai-turn">
          <div className="ms-auto max-w-[85%] rounded-xl bg-accent-subtle px-4 py-2 text-[13px] text-fg">{turn.question}</div>
          <Answer result={turn.result} />
        </div>
      ))}

      {pending && <p className="text-[12px] text-fg-muted" role="status">{ta.thinking}</p>}
      <ErrorBox error={error} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="flex items-end gap-2"
      >
        <Textarea value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={ta.placeholder} rows={2} maxLength={2000} aria-label={ta.placeholder} />
        <Button type="submit" variant="primary" size="md" disabled={pending || question.trim().length < 3} aria-label={ta.ask}>
          <Send className="h-4 w-4" strokeWidth={2} />
        </Button>
      </form>
      {turns.length > 0 && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setTurns([])}>
          {ta.newChat}
        </Button>
      )}
    </div>
  );
}

function Answer({ result }: { result: AssistantResult }) {
  const t = useT();
  const ta = t.ai;
  const byId = new Map(result.sources.map((s) => [s.id, s]));
  if (!result.answer) {
    const msg = result.notice === "refused" ? ta.refused : result.notice === "invalid_output" ? ta.invalid : ta.incomplete;
    return <Card><CardContent className="text-[13px] text-fg-muted">{msg}</CardContent></Card>;
  }
  const a = result.answer;
  const cite = (ids: string[]) =>
    ids.map((id) => {
      const s = byId.get(id);
      return s ? (
        <Link key={id} href={s.href} title={s.label} className="ms-1 inline-block rounded bg-bg-elevated px-1 font-mono text-[10px] text-accent-fg hover:text-accent" dir="ltr">
          {id}
        </Link>
      ) : null;
    });
  const section = (title: string, children: React.ReactNode, testid: string) => (
    <div data-testid={testid}>
      <div className="mb-1 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">{title}</div>
      {children}
    </div>
  );
  return (
    <Card>
      <CardContent className="space-y-4 text-[13px]">
        <div className="flex items-start gap-2">
          <Sparkles className="h-4 w-4 mt-0.5 text-accent shrink-0" strokeWidth={2} />
          <p className="text-fg leading-relaxed">{a.summary}</p>
        </div>
        {a.data.length > 0 &&
          section(
            ta.data,
            <ul className="space-y-1 ps-4 list-disc text-fg">
              {a.data.map((d, i) => (
                <li key={i}>
                  {d.statement}
                  {cite(d.sources)}
                </li>
              ))}
            </ul>,
            "ai-data"
          )}
        {a.inferences.length > 0 &&
          section(
            ta.inferences,
            <ul className="space-y-1 ps-4 list-disc text-fg-muted italic">
              {a.inferences.map((d, i) => (
                <li key={i}>
                  {d.statement}
                  {cite(d.sources)}
                </li>
              ))}
            </ul>,
            "ai-inferences"
          )}
        {a.recommendations.length > 0 &&
          section(
            ta.recommendations,
            <ul className="space-y-2">
              {a.recommendations.map((r, i) => (
                <li key={i} className="rounded-lg border border-bg-border px-3 py-2">
                  {r.requires_human_review && (
                    <span className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-warning-fg">
                      <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                      {ta.humanReview}
                    </span>
                  )}
                  <span className="text-fg">{r.statement}</span>
                  {cite(r.sources)}
                </li>
              ))}
            </ul>,
            "ai-recommendations"
          )}
        {a.limitations.length > 0 &&
          section(
            ta.limitations,
            <ul className="space-y-1 ps-4 list-disc text-[12px] text-fg-subtle">
              {a.limitations.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>,
            "ai-limitations"
          )}
        {result.sources.length > 0 &&
          section(
            ta.sources,
            <ol className="space-y-0.5 text-[11px] text-fg-muted">
              {result.sources.map((s) => (
                <li key={s.id}>
                  <span className="font-mono" dir="ltr">{s.id}</span>{" "}
                  <Link href={s.href} className="hover:text-fg">
                    {s.label}
                  </Link>
                </li>
              ))}
            </ol>,
            "ai-sources"
          )}
        <p className="text-[11px] text-fg-subtle">
          {fmt(ta.toolsUsed, { tools: [...new Set(result.toolCalls.map((c) => c.name.replace(/_/g, " ")))].join(", ") || "—" })}
          {result.removedUnsourced > 0 && ` — ${fmt(ta.removed, { n: result.removedUnsourced })}`}
        </p>
      </CardContent>
    </Card>
  );
}
