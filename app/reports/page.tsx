"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { FileBarChart, Download, Printer, FileText, Calendar } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { reportTemplates, generateReport } from "@/lib/reports";
import { currentUser } from "@/lib/mock-data";

export default function ReportsPage() {
  const [selectedId, setSelectedId] = useState(reportTemplates[0].id);
  const report = generateReport(selectedId);
  const today = new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <AppShell title="Reports Center" subtitle="Executive summaries & exports" breadcrumb="Reports" sampleData>
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 no-print"
      >
        <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
          Board-ready in one click.
        </h2>
        <p className="mt-2 text-sm text-fg-muted max-w-xl">
          Generate executive summaries from live TALYX data and export them to PDF.
        </p>
      </motion.section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Template list */}
        <div className="lg:col-span-1 space-y-2 no-print">
          <h3 className="text-[11px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-1 px-1">
            Report templates
          </h3>
          {reportTemplates.map((t) => {
            const active = t.id === selectedId;
            return (
              <button
                key={t.id}
                onClick={() => setSelectedId(t.id)}
                className={cn(
                  "w-full text-start rounded-xl border p-4 transition-all",
                  active
                    ? "border-accent/40 bg-accent-subtle"
                    : "border-bg-border bg-bg-surface hover:border-bg-border-strong hover:bg-bg-elevated/50"
                )}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-tight text-fg">
                    <FileText className={cn("h-3.5 w-3.5", active ? "text-accent" : "text-fg-subtle")} strokeWidth={2} />
                    {t.name}
                  </span>
                  <Badge variant="outline">{t.cadence}</Badge>
                </div>
                <p className="text-[11px] text-fg-muted leading-snug">{t.description}</p>
              </button>
            );
          })}
        </div>

        {/* Generated document */}
        <div className="lg:col-span-2">
          <div className="flex items-center justify-end gap-2 mb-3 no-print">
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <Button variant="primary" size="sm" onClick={() => window.print()}>
              <Download className="h-3.5 w-3.5" /> Export PDF
            </Button>
          </div>

          <Card className="print-doc overflow-hidden">
            {/* Letterhead */}
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-bg-border print-rule">
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-accent-secondary text-white text-[13px] font-bold">
                    T
                  </span>
                  <span className="text-[13px] font-semibold tracking-tight text-fg">
                    TALYX <span className="text-fg-subtle font-normal">AI</span>
                  </span>
                </div>
                <h3 className="text-xl font-semibold tracking-tight text-fg leading-tight">
                  {report.title}
                </h3>
                <p className="text-[12px] text-fg-muted mt-0.5">{report.subtitle}</p>
              </div>
              <div className="text-end text-[11px] text-fg-subtle leading-relaxed">
                <div className="inline-flex items-center gap-1 justify-end">
                  <Calendar className="h-3 w-3" /> {today}
                </div>
                <div>Prepared by {currentUser.name}</div>
                <div>{currentUser.department}</div>
              </div>
            </div>

            {/* KPI grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-bg-border print-rule">
              {report.kpis.map((k) => (
                <div key={k.label} className="bg-bg-surface px-5 py-4">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-2">
                    {k.label}
                  </div>
                  <div className="text-2xl font-semibold tracking-tightest text-fg leading-none">
                    {k.value}
                  </div>
                </div>
              ))}
            </div>

            <CardContent className="space-y-5 px-6 py-6">
              {/* Narrative */}
              <div>
                <h4 className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-2">
                  Executive summary
                </h4>
                <div className="space-y-3">
                  {report.narrative.map((p, i) => (
                    <p key={i} className="text-[13px] text-fg leading-relaxed">
                      {p}
                    </p>
                  ))}
                </div>
              </div>

              {/* Findings */}
              <div>
                <h4 className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-2">
                  Key findings & recommendations
                </h4>
                <ul className="space-y-2">
                  {report.findings.map((f, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-[13px] text-fg leading-relaxed">
                      <span className="mt-1.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-accent text-[10px] font-semibold">
                        {i + 1}
                      </span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <p className="text-[10px] text-fg-subtle border-t border-bg-border print-rule pt-3">
                Generated by TALYX AI from live talent data on {today}. Confidential — for internal use only.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
