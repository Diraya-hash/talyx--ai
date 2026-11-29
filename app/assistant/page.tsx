"use client";

import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sparkles, ArrowUp, Lightbulb, User } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { currentUser } from "@/lib/mock-data";
import {
  generateAnswer,
  suggestedPrompts,
  type AssistantAnswer,
} from "@/lib/assistant";

type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  interventions?: string[];
};

const GREETING: Msg = {
  id: "greeting",
  role: "assistant",
  content: `Hi ${currentUser.name.split(" ")[0]} — I'm your TALYX assistant. I can analyze talent, succession, learning, and skills across the organization and recommend interventions. What would you like to know?`,
};

export default function AssistantPage() {
  const [messages, setMessages] = useState<Msg[]>([GREETING]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || thinking) return;

    const userMsg: Msg = { id: `u-${Date.now()}`, role: "user", content: trimmed };
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setThinking(true);

    // Simulate analysis latency; replace with a Claude API call server-side.
    const answer: AssistantAnswer = generateAnswer(trimmed);
    setTimeout(() => {
      setMessages((m) => [
        ...m,
        { id: `a-${Date.now()}`, role: "assistant", content: answer.content, interventions: answer.interventions },
      ]);
      setThinking(false);
    }, 650);
  }

  return (
    <AppShell title="AI Assistant" subtitle="Talent intelligence chat" breadcrumb="Assistant" sampleData>
      <div className="flex flex-col h-[calc(100vh-10.5rem)] max-w-3xl mx-auto">
        {/* Conversation */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto pe-1 space-y-5">
          {messages.map((m) => (
            <Message key={m.id} msg={m} onPrompt={send} />
          ))}

          {thinking && (
            <div className="flex items-start gap-3">
              <AssistantAvatar />
              <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-bg-border bg-bg-surface px-4 py-3">
                <Dot delay={0} />
                <Dot delay={0.15} />
                <Dot delay={0.3} />
              </div>
            </div>
          )}
        </div>

        {/* Suggested prompts (only before first user message) */}
        {messages.length === 1 && (
          <div className="flex flex-wrap gap-2 py-3">
            {suggestedPrompts.map((p) => (
              <button
                key={p}
                onClick={() => send(p)}
                className="inline-flex items-center gap-1.5 rounded-full border border-bg-border bg-bg-surface px-3 py-1.5 text-[12px] text-fg-muted hover:border-accent/40 hover:text-fg transition-colors"
              >
                <Lightbulb className="h-3 w-3 text-accent" strokeWidth={2} />
                {p}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="mt-3 relative"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-bg-border bg-bg-surface p-2 focus-within:border-accent/40 transition-colors glow-border">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={1}
              placeholder="Ask about retention, succession, skills, learning…"
              className="flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg placeholder:text-fg-subtle outline-none max-h-32"
            />
            <button
              type="submit"
              disabled={!input.trim() || thinking}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-glow disabled:opacity-40 disabled:shadow-none transition-opacity"
              aria-label="Send"
            >
              <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </div>
          <p className="mt-2 text-center text-[10px] text-fg-subtle">
            Answers are generated from your TALYX data. Verify before acting on people decisions.
          </p>
        </form>
      </div>
    </AppShell>
  );
}

function Message({ msg, onPrompt }: { msg: Msg; onPrompt: (t: string) => void }) {
  const isUser = msg.role === "user";
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={cn("flex items-start gap-3", isUser && "flex-row-reverse")}
    >
      {isUser ? (
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-bg-elevated text-fg-muted">
          <User className="h-3.5 w-3.5" strokeWidth={2} />
        </span>
      ) : (
        <AssistantAvatar />
      )}
      <div className={cn("min-w-0 max-w-[85%]", isUser && "items-end")}>
        <div
          className={cn(
            "rounded-2xl px-4 py-3 text-[13px] leading-relaxed whitespace-pre-wrap",
            isUser
              ? "rounded-tr-sm bg-accent text-white"
              : "rounded-tl-sm border border-bg-border bg-bg-surface text-fg"
          )}
        >
          {msg.content}
        </div>

        {msg.interventions && msg.interventions.length > 0 && (
          <div className="mt-3">
            <div className="flex items-center gap-1.5 mb-2 text-accent-fg">
              <Sparkles className="h-3 w-3 text-accent" strokeWidth={2} />
              <span className="text-[10px] uppercase tracking-[0.12em] font-semibold">
                Recommended interventions
              </span>
            </div>
            <ul className="space-y-1.5">
              {msg.interventions.map((rec, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 rounded-lg border border-bg-border bg-bg-elevated/40 px-3 py-2 text-[12px] text-fg-muted"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  <span>{rec}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function AssistantAvatar() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-secondary text-white shadow-glow">
      <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
    </span>
  );
}

function Dot({ delay }: { delay: number }) {
  return (
    <motion.span
      className="h-1.5 w-1.5 rounded-full bg-fg-subtle"
      animate={{ opacity: [0.3, 1, 0.3] }}
      transition={{ duration: 1, repeat: Infinity, delay }}
    />
  );
}
