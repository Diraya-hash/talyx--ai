"use client";

import { motion } from "framer-motion";
import { LayoutGrid, Users, CheckCircle2, Target, Sparkles, Plus } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { StatCard } from "@/components/dashboard/stat-card";
import { NineBoxGrid } from "@/components/succession/nine-box-grid";
import { CriticalRolesList } from "@/components/succession/critical-roles-list";
import { CalibrationSessions } from "@/components/talent-review/calibration-sessions";
import { employees, calibrationSessions, readyNowCount } from "@/lib/mock-data";

export default function TalentReviewPage() {
  const activeSessions = calibrationSessions.filter((s) => s.status !== "completed").length;
  const agreements = calibrationSessions.reduce((sum, s) => sum + s.agreements, 0);

  return (
    <AppShell title="Talent Review" subtitle="Calibration & succession" breadcrumb="Talent Review">
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
            Calibrate talent, fairly.
          </h2>
          <p className="mt-2 text-sm text-fg-muted max-w-xl">
            Run the 9-box, facilitate calibration sessions, and keep succession
            decisions grounded in evidence.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Plus className="h-3.5 w-3.5" /> New session
          </Button>
          <Button variant="primary" size="sm">
            <Sparkles className="h-3.5 w-3.5" /> AI Calibrate
          </Button>
        </div>
      </motion.section>

      {/* KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard
          label="Employees Calibrated"
          value={employees.length}
          delta={{ value: "12 in 9-box", positive: true }}
          icon={Users}
          spark={[4, 6, 7, 9, 10, 11, 12]}
          delay={0}
        />
        <StatCard
          label="Active Sessions"
          value={activeSessions}
          delta={{ value: "2 this month", positive: true }}
          icon={LayoutGrid}
          spark={[1, 1, 2, 2, 2, 2, 2]}
          sparkColor="#3B82F6"
          delay={0.05}
        />
        <StatCard
          label="Rating Agreements"
          value={agreements}
          delta={{ value: "+7 this Q", positive: true }}
          icon={CheckCircle2}
          spark={[2, 4, 6, 9, 11, 13, 14]}
          sparkColor="#10B981"
          delay={0.1}
        />
        <StatCard
          label="Ready Now"
          value={readyNowCount}
          delta={{ value: "+4 this Q", positive: true }}
          icon={Target}
          spark={[1, 1, 2, 2, 3, 3, 3]}
          sparkColor="#F59E0B"
          delay={0.15}
        />
      </section>

      {/* Tabs */}
      <Tabs defaultValue="9box">
        <TabsList>
          <TabsTrigger value="9box">9-Box Grid</TabsTrigger>
          <TabsTrigger value="calibration">Calibration Sessions</TabsTrigger>
          <TabsTrigger value="succession">Succession</TabsTrigger>
        </TabsList>

        <TabsContent value="9box">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Performance × Potential Matrix</CardTitle>
                <CardDescription>
                  {employees.length} employees calibrated · Click any avatar to view profile
                </CardDescription>
              </div>
              <Badge variant="accent">
                <Sparkles className="h-3 w-3" strokeWidth={2.5} /> AI-calibrated
              </Badge>
            </CardHeader>
            <CardContent>
              <NineBoxGrid />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="calibration">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Calibration Sessions</CardTitle>
                <CardDescription>
                  Facilitated reviews to align ratings across panels
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm">
                <Plus className="h-3.5 w-3.5" /> Schedule
              </Button>
            </CardHeader>
            <CalibrationSessions />
          </Card>
        </TabsContent>

        <TabsContent value="succession">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Critical Roles & Successor Pipeline</CardTitle>
                <CardDescription>
                  Roles flagged as business-critical with readiness assessment
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm">+ Add role</Button>
            </CardHeader>
            <CriticalRolesList />
          </Card>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
