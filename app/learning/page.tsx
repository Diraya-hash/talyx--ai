"use client";

import { motion } from "framer-motion";
import {
  GraduationCap,
  Clock,
  Target,
  Gauge,
  Star,
  Download,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/dashboard/stat-card";
import { LearningHoursChart } from "@/components/charts/learning-hours";
import { cn } from "@/lib/utils";
import {
  learningKpis,
  departmentLearning,
  skillsReadinessByCategory,
  topCourses,
} from "@/lib/mock-data";

const categoryTone: Record<string, string> = {
  Leadership: "info",
  Technical: "accent",
  Behavioral: "success",
  Strategic: "warning",
};

export default function LearningDashboardPage() {
  return (
    <AppShell title="Learning Dashboard" subtitle="L&D performance" breadcrumb="Learning" sampleData>
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
            Learning that moves the needle.
          </h2>
          <p className="mt-2 text-sm text-fg-muted max-w-xl">
            Completion, learning hours, skills readiness, and how every department
            compares.
          </p>
        </div>
        <Button variant="outline" size="sm">
          <Download className="h-3.5 w-3.5" /> Export
        </Button>
      </motion.section>

      {/* KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard
          label="Completion Rate"
          value={`${learningKpis.completionRate}%`}
          delta={{ value: "+6 pts", positive: true }}
          icon={Target}
          spark={[64, 68, 71, 74, 78, 80, 82]}
          delay={0}
        />
        <StatCard
          label="Learning Hours"
          value={learningKpis.learningHours.toLocaleString()}
          delta={{ value: `${learningKpis.hoursPerEmployee}h / employee`, positive: true }}
          icon={Clock}
          spark={[1680, 1820, 1990, 2140, 2280, 2410, 2500]}
          sparkColor="#3B82F6"
          delay={0.05}
        />
        <StatCard
          label="Skills Readiness"
          value={`${learningKpis.skillsReadiness}%`}
          delta={{ value: "+3 pts", positive: true }}
          icon={Gauge}
          spark={[66, 68, 69, 71, 72, 73, 74]}
          sparkColor="#10B981"
          delay={0.1}
        />
        <StatCard
          label="Active Learners"
          value={learningKpis.activeLearners.toLocaleString()}
          delta={{ value: `${learningKpis.coursesCompleted.toLocaleString()} completed`, positive: true }}
          icon={GraduationCap}
          spark={[820, 880, 920, 970, 1010, 1040, 1064]}
          sparkColor="#F59E0B"
          delay={0.15}
        />
      </section>

      {/* Hours trend + skills readiness */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Learning Hours</CardTitle>
              <CardDescription>Monthly hours delivered vs target</CardDescription>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-fg-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent" /> Hours
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-info" /> Target
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <LearningHoursChart />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Skills Readiness</CardTitle>
              <CardDescription>By competency category</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {skillsReadinessByCategory.map((s) => (
              <div key={s.category}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[12px] font-medium text-fg">{s.category}</span>
                  <span className="font-mono text-[11px] text-fg-muted">{s.ready}% ready</span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-bg-elevated">
                  <div className="bg-accent" style={{ width: `${s.ready}%` }} />
                  <div className="bg-warning/60" style={{ width: `${s.developing}%` }} />
                  <div className="bg-danger/50" style={{ width: `${s.gap}%` }} />
                </div>
              </div>
            ))}
            <div className="flex items-center gap-3 pt-2 text-[10px] text-fg-subtle">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent" /> Ready
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-warning/60" /> Developing
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-danger/50" /> Gap
              </span>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Department comparison */}
      <section className="mb-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Department Comparison</CardTitle>
              <CardDescription>Completion, hours per employee & skills readiness</CardDescription>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-bg-border text-start">
                  <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">Department</th>
                  <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">Completion</th>
                  <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold hidden sm:table-cell">Hrs / emp</th>
                  <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">Readiness</th>
                  <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold text-end hidden md:table-cell">Learners</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-bg-border">
                {departmentLearning.map((d, i) => (
                  <motion.tr
                    key={d.dept}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.04 }}
                    className="hover:bg-bg-elevated/40 transition-colors"
                  >
                    <td className="px-5 py-3 text-[13px] font-medium text-fg">{d.dept}</td>
                    <td className="px-5 py-3 w-44">
                      <div className="flex items-center gap-2">
                        <Progress value={d.completion} className="flex-1" />
                        <span className="font-mono text-[11px] text-fg-muted w-8 text-end">{d.completion}%</span>
                      </div>
                    </td>
                    <td className="px-5 py-3 hidden sm:table-cell font-mono text-[12px] text-fg-muted">{d.hours}h</td>
                    <td className="px-5 py-3">
                      <Badge variant={d.readiness >= 75 ? "success" : d.readiness >= 65 ? "info" : "warning"}>
                        {d.readiness}%
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-end hidden md:table-cell font-mono text-[12px] text-fg-muted">
                      {d.learners}
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      {/* Top courses */}
      <section>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top Courses</CardTitle>
              <CardDescription>Highest engagement this cycle</CardDescription>
            </div>
          </CardHeader>
          <div className="divide-y divide-bg-border">
            {topCourses.map((c, i) => (
              <motion.div
                key={c.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.04 }}
                className="grid grid-cols-12 items-center gap-4 px-5 py-3 hover:bg-bg-elevated/40 transition-colors"
              >
                <div className="col-span-12 sm:col-span-5 min-w-0">
                  <div className="text-[13px] font-medium text-fg truncate">{c.title}</div>
                  <div className="mt-1">
                    <Badge variant={(categoryTone[c.category] as "info") ?? "default"}>{c.category}</Badge>
                  </div>
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">Completion</span>
                    <span className="font-mono text-[11px] text-fg">{c.completion}%</span>
                  </div>
                  <Progress value={c.completion} />
                </div>
                <div className="col-span-4 sm:col-span-2 text-[12px] text-fg-muted font-mono">
                  {c.enrolled} enrolled
                </div>
                <div className="col-span-4 sm:col-span-2 flex items-center justify-end gap-1 text-[12px] text-fg">
                  <Star className="h-3.5 w-3.5 text-warning-fg" strokeWidth={2} fill="currentColor" />
                  <span className="font-mono">{c.rating}</span>
                </div>
              </motion.div>
            ))}
          </div>
        </Card>
      </section>
    </AppShell>
  );
}
