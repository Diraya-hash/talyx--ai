"use client";

import * as React from "react";
import { useT } from "@/components/role-provider";
import { ErrorBox, Input, SubmitButton, Textarea, useApi } from "@/components/ui/form";

type Subject = { kind: "goal" | "competency"; id: string; label: string; meta: string };

export function RatingForm({
  reviewId,
  mode,
  scaleMax,
  subjects,
  selfRatings,
}: {
  reviewId: string;
  mode: "self" | "manager";
  scaleMax: number;
  subjects: Subject[];
  selfRatings: Record<string, number>;
}) {
  const t = useT();
  const { call, pending, error } = useApi();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const pick = (kind: Subject["kind"]) =>
      subjects
        .filter((s) => s.kind === kind && fd.get(`r-${s.id}`) !== "")
        .map((s) => ({
          [kind === "goal" ? "goalId" : "competencyId"]: s.id,
          rating: Number(fd.get(`r-${s.id}`)),
          comment: (fd.get(`c-${s.id}`) as string) || null,
        }));
    await call("POST", `reviews/${reviewId}/${mode}`, {
      comment: (fd.get("comment") as string) || null,
      goalRatings: pick("goal"),
      competencyRatings: pick("competency"),
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {subjects.map((s) => (
        <div key={s.id} className="grid gap-2 rounded-lg border border-bg-border p-3 sm:grid-cols-[1fr_96px]">
          <div>
            <div className="text-[13px] text-fg">{s.label}</div>
            <div className="text-[11px] text-fg-subtle">
              {s.kind === "goal" ? t.review.goals : t.review.competencies} — {s.meta}
              {mode === "manager" && selfRatings[s.id] != null && ` — ${t.review.self}: ${selfRatings[s.id]}`}
            </div>
            <Input name={`c-${s.id}`} placeholder={t.review.comment} className="mt-2" />
          </div>
          <Input
            name={`r-${s.id}`}
            type="number"
            min={1}
            max={scaleMax}
            step={0.5}
            required
            aria-label={`${t.common.rating}: ${s.label}`}
            className="font-mono"
          />
        </div>
      ))}
      <Textarea name="comment" placeholder={t.review.overallComment} />
      <ErrorBox error={error} />
      <SubmitButton pending={pending}>{mode === "manager" ? t.review.submitManager : t.review.submitSelf}</SubmitButton>
    </form>
  );
}
