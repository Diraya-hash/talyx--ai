"use client";

import { motion } from "framer-motion";
import {
  Users,
  Target,
  GraduationCap,
  GitBranch,
  TrendingUp,
  Zap,
  AlertCircle,
  Award,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/dashboard/stat-card";
import { AIInsightsCard } from "@/components/dashboard/ai-insights-card";
import { LearningTrendChart } from "@/components/charts/learning-trend";
import { SkillDistributionChart, SkillDistributionLegend } from "@/components/charts/skill-distribution";
import { DepartmentReadinessChart } from "@/components/charts/department-readiness";
import { Avatar } from "@/components/ui/avatar";
import { orgMetrics, employees, currentUser } from "@/lib/mock-data";
import { Progress } from "@/components/ui/progress";

export default function DashboardPage() {
  const hipos = employees.filter((e) => e.isHiPo).slice(0, 5);

  return (
    <AppShell title="Overview" subtitle="Q2 · 2026" breadcrumb="Dashboard">
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-fg-muted mb-2">
              Welcome back, {currentUser.name.split(" ")[0]}
            </p>
            <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
              Your organization at a glance.
            </h2>
            <p className="mt-2 text-sm text-fg-muted max-w-xl">
              Real-time talent intelligence across {orgMetrics.headcount.toLocaleString()} employees.
              Updated 4 minutes ago.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              All systems operational
            </Badge>
          </div>
        </div>
      </motion.section>

      {/* KPI grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard
          label="Total Headcount"
          value={orgMetrics.headcount.toLocaleString()}
          delta={{ value: "+3.2%", positive: true }}
          icon={Users}
          spark={[1180, 1195, 1210, 1218, 1225, 1238, 1247]}
          delay={0}
        />
        <StatCard
          label="High Potentials"
          value={orgMetrics.hipo}
          delta={{ value: "+12 identified", positive: true }}
          icon={Award}
          spark={[62, 66, 71, 74, 78, 81, 84]}
          sparkColor="#10B981"
          delay={0.05}
        />
        <StatCard
          label="Open Skill Gaps"
          value={orgMetrics.skillGaps}
          delta={{ value: "-8 closed", positive: true }}
          icon={Target}
          spark={[180, 175, 170, 168, 162, 159, 156]}
          sparkColor="#F59E0B"
          delay={0.1}
        />
        <StatCard
          label="Succession Readiness"
          value={`${orgMetrics.successionReadiness}%`}
          delta={{ value: "+4.1%", positive: true }}
          icon={GitBranch}
          spark={[58, 60, 62, 63, 65, 67, 68]}
          sparkColor="#3B82F6"
          delay={0.15}
        />
      </section>

      {/* Two-column row: AI insights + charts */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-1">
          <AIInsightsCard />
        </div>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Learning Completion</CardTitle>
              <CardDescription>Monthly trend vs target</CardDescription>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-fg-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-accent" /> Completion
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-info" /> Target
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <LearningTrendChart />
          </CardContent>
        </Card>
      </section>

      {/* Three-column row: skill distribution + dept readiness + HiPos */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Skill distribution */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Skills Coverage</CardTitle>
              <CardDescription>By competency category</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <SkillDistributionChart />
            <div className="mt-4 pt-4 border-t border-bg-border">
              <SkillDistributionLegend />
            </div>
          </CardContent>
        </Card>

        {/* Department readiness */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Department Readiness</CardTitle>
              <CardDescription>Capability vs gap by team</CardDescription>
            </div>
            <Badge variant="accent">
              <Zap className="h-3 w-3" strokeWidth={2.5} /> AI-ranked
            </Badge>
          </CardHeader>
          <CardContent>
            <DepartmentReadinessChart />
          </CardContent>
        </Card>
      </section>

      {/* High Potentials list */}
      <section>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>High-Potential Talent</CardTitle>
              <CardDescription>Top performers identified for accelerated development</CardDescription>
            </div>
            <button className="text-[11px] font-medium text-fg-muted hover:text-fg transition-colors">
              View all {orgMetrics.hipo} →
            </button>
          </CardHeader>
          <div className="divide-y divide-bg-border">
            {hipos.map((emp, i) => (
              <motion.div
                key={emp.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 + i * 0.05 }}
                className="grid grid-cols-12 items-center gap-4 px-5 py-3 hover:bg-bg-elevated/40 transition-colors"
              >
                <div className="col-span-12 sm:col-span-4 flex items-center gap-3 min-w-0">
                  <Avatar initials={emp.initials} gradient={emp.avatarColor} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-fg truncate">{emp.name}</div>
                    <div className="text-[11px] text-fg-subtle truncate">{emp.role}</div>
                  </div>
                </div>

                <div className="hidden sm:block col-span-2">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold mb-1">
                    Department
                  </div>
                  <div className="text-[12px] text-fg-muted">{emp.department}</div>
                </div>

                <div className="col-span-6 sm:col-span-3">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
                      Skills
                    </span>
                    <span className="font-mono text-[11px] text-fg">{emp.skillsScore}%</span>
                  </div>
                  <Progress value={emp.skillsScore} />
                </div>

                <div className="col-span-3 sm:col-span-2 flex justify-end">
                  {emp.retentionRisk === "high" ? (
                    <Badge variant="danger">
                      <AlertCircle className="h-3 w-3" strokeWidth={2.5} /> Risk
                    </Badge>
                  ) : emp.retentionRisk === "medium" ? (
                    <Badge variant="warning">Watch</Badge>
                  ) : (
                    <Badge variant="success">Stable</Badge>
                  )}
                </div>

                <div className="hidden sm:block col-span-1 text-right">
                  <TrendingUp className="h-3.5 w-3.5 text-success-fg ml-auto" strokeWidth={2} />
                </div>
              </motion.div>
            ))}
          </div>
        </Card>
      </section>
    </AppShell>
  );
}
