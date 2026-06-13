"use client";

import { motion } from "framer-motion";
import {
  Users,
  Award,
  TrendingUp,
  AlertCircle,
  Sparkles,
  Search,
  Filter,
  ArrowUpRight,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { employees, talentPools, orgMetrics, atRiskCount } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

const poolColors = {
  violet: "from-violet-500/20 to-fuchsia-500/10 border-violet-500/30",
  blue: "from-blue-500/20 to-cyan-500/10 border-blue-500/30",
  emerald: "from-emerald-500/20 to-teal-500/10 border-emerald-500/30",
  amber: "from-amber-500/20 to-orange-500/10 border-amber-500/30",
};

const poolDots = {
  violet: "bg-violet-400",
  blue: "bg-blue-400",
  emerald: "bg-emerald-400",
  amber: "bg-amber-400",
};

export default function TalentPage() {
  return (
    <AppShell title="Talent Management" subtitle="Pools & profiles" breadcrumb="Talent">
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
            Identify, segment, and grow.
          </h2>
          <p className="mt-2 text-sm text-fg-muted max-w-xl">
            Group your workforce into dynamic talent pools with AI-driven scoring.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Filter className="h-3.5 w-3.5" /> Filter
          </Button>
          <Button variant="primary" size="sm">
            <Sparkles className="h-3.5 w-3.5" /> Identify HiPos
          </Button>
        </div>
      </motion.section>

      {/* Talent pools */}
      <section className="mb-8">
        <h3 className="text-[11px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mb-3">
          Talent Pools
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {talentPools.map((pool, i) => (
            <motion.div
              key={pool.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className={cn(
                "relative overflow-hidden rounded-xl border bg-gradient-to-br p-4 hover:scale-[1.02] transition-transform cursor-pointer",
                poolColors[pool.color as keyof typeof poolColors]
              )}
            >
              <div className="flex items-start justify-between mb-4">
                <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-fg-muted font-semibold">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      poolDots[pool.color as keyof typeof poolDots]
                    )}
                  />
                  {pool.name}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-fg-subtle" strokeWidth={2} />
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-3xl font-semibold tracking-tightest text-fg leading-none">
                    {pool.count}
                  </div>
                  <div className="text-[11px] text-fg-muted mt-1.5 leading-snug">
                    {pool.description}
                  </div>
                </div>
                <span
                  className={cn(
                    "text-[11px] font-mono font-medium",
                    pool.growth.startsWith("+") ? "text-success-fg" : "text-warning-fg"
                  )}
                >
                  {pool.growth}
                </span>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* KPI row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatLite label="Total Workforce" value={orgMetrics.headcount.toLocaleString()} icon={Users} />
        <StatLite label="High Potentials" value={orgMetrics.hipo} icon={Award} />
        <StatLite label="Avg Tenure" value={`${orgMetrics.avgTenure}y`} icon={TrendingUp} />
        <StatLite label="At Risk" value={atRiskCount} icon={AlertCircle} />
      </section>

      {/* Employee directory */}
      <Tabs defaultValue="all">
        <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
          <TabsList>
            <TabsTrigger value="all">All ({employees.length})</TabsTrigger>
            <TabsTrigger value="hipo">HiPos</TabsTrigger>
            <TabsTrigger value="risk">At Risk</TabsTrigger>
            <TabsTrigger value="ready">Ready Now</TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-bg-border bg-bg-surface w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-fg-subtle" />
            <input
              type="text"
              placeholder="Search talent…"
              className="flex-1 bg-transparent text-xs text-fg placeholder:text-fg-subtle outline-none"
            />
          </div>
        </div>

        <TabsContent value="all">
          <Card>
            <EmployeeTable employees={employees} />
          </Card>
        </TabsContent>
        <TabsContent value="hipo">
          <Card>
            <EmployeeTable employees={employees.filter((e) => e.isHiPo)} />
          </Card>
        </TabsContent>
        <TabsContent value="risk">
          <Card>
            <EmployeeTable
              employees={employees.filter((e) => e.retentionRisk !== "low")}
            />
          </Card>
        </TabsContent>
        <TabsContent value="ready">
          <Card>
            <EmployeeTable
              employees={employees.filter((e) => e.readiness === "ready_now")}
            />
          </Card>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function StatLite({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  icon: typeof Users;
}) {
  return (
    <div className="rounded-xl border border-bg-border bg-bg-surface p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] text-fg-muted font-medium">{label}</span>
        <Icon className="h-3.5 w-3.5 text-fg-subtle" strokeWidth={1.75} />
      </div>
      <div className="text-2xl font-semibold tracking-tightest text-fg leading-none">
        {value}
      </div>
    </div>
  );
}

function EmployeeTable({ employees }: { employees: typeof import("@/lib/mock-data").employees }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-bg-border text-left">
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
              Employee
            </th>
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold hidden md:table-cell">
              Department
            </th>
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold hidden lg:table-cell">
              Tenure
            </th>
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold">
              Skills
            </th>
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold hidden sm:table-cell">
              Status
            </th>
            <th className="px-5 py-3 text-[10px] uppercase tracking-[0.12em] text-fg-subtle font-semibold text-right">
              Risk
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-bg-border">
          {employees.map((emp, i) => (
            <motion.tr
              key={emp.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.03 }}
              className="hover:bg-bg-elevated/40 transition-colors"
            >
              <td className="px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="relative">
                    <Avatar initials={emp.initials} gradient={emp.avatarColor} size="sm" />
                    {emp.isHiPo && (
                      <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent ring-2 ring-bg-surface" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-fg truncate">
                      {emp.name}
                    </div>
                    <div className="text-[11px] text-fg-subtle truncate">{emp.role}</div>
                  </div>
                </div>
              </td>
              <td className="px-5 py-3 hidden md:table-cell text-[12px] text-fg-muted">
                {emp.department}
              </td>
              <td className="px-5 py-3 hidden lg:table-cell text-[12px] text-fg-muted font-mono">
                {emp.tenure}y
              </td>
              <td className="px-5 py-3 w-40">
                <div className="flex items-center gap-2">
                  <Progress value={emp.skillsScore} className="flex-1" />
                  <span className="font-mono text-[11px] text-fg-muted">
                    {emp.skillsScore}
                  </span>
                </div>
              </td>
              <td className="px-5 py-3 hidden sm:table-cell">
                {emp.readiness === "ready_now" ? (
                  <Badge variant="success">Ready</Badge>
                ) : emp.readiness === "ready_1_2" ? (
                  <Badge variant="info">1-2y</Badge>
                ) : emp.readiness === "ready_3_5" ? (
                  <Badge variant="default">3-5y</Badge>
                ) : (
                  <Badge variant="outline">—</Badge>
                )}
              </td>
              <td className="px-5 py-3 text-right">
                {emp.retentionRisk === "high" ? (
                  <Badge variant="danger">High</Badge>
                ) : emp.retentionRisk === "medium" ? (
                  <Badge variant="warning">Med</Badge>
                ) : (
                  <Badge variant="outline">Low</Badge>
                )}
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
