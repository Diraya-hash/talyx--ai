"use client";

import { motion } from "framer-motion";
import { GitBranch, AlertTriangle, Users, Target, Sparkles } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { StatCard } from "@/components/dashboard/stat-card";
import { NineBoxGrid } from "@/components/succession/nine-box-grid";
import { CriticalRolesList } from "@/components/succession/critical-roles-list";
import { orgMetrics, readyNowCount } from "@/lib/mock-data";

export default function SuccessionPage() {
  return (
    <AppShell
      title="Succession Planning"
      subtitle="Pipeline & readiness"
      breadcrumb="Succession"
    >
      {/* Hero */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="mb-8 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h2 className="text-3xl lg:text-4xl font-semibold tracking-tightest text-fg leading-tight">
            Build leadership depth.
          </h2>
          <p className="mt-2 text-sm text-fg-muted max-w-xl">
            Identify successors, surface bench risk, and accelerate readiness across
            critical roles.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            Export pipeline
          </Button>
          <Button variant="primary" size="sm">
            <Sparkles className="h-3.5 w-3.5" /> AI Match Successors
          </Button>
        </div>
      </motion.section>

      {/* KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard
          label="Succession Readiness"
          value={`${orgMetrics.successionReadiness}%`}
          delta={{ value: "+4.1%", positive: true }}
          icon={GitBranch}
          spark={[58, 60, 62, 63, 65, 67, 68]}
          delay={0}
        />
        <StatCard
          label="Bench Strength"
          value={orgMetrics.bench}
          delta={{ value: "+3", positive: true }}
          icon={Users}
          spark={[18, 19, 20, 21, 22, 23, 24]}
          sparkColor="#10B981"
          delay={0.05}
        />
        <StatCard
          label="Critical Roles at Risk"
          value={orgMetrics.criticalRolesAtRisk}
          delta={{ value: "-2 closed", positive: true }}
          icon={AlertTriangle}
          spark={[12, 11, 10, 9, 9, 8, 7]}
          sparkColor="#F59E0B"
          delay={0.1}
        />
        <StatCard
          label="Ready Now"
          value={readyNowCount}
          delta={{ value: "+4 this Q", positive: true }}
          icon={Target}
          spark={[6, 7, 8, 9, 10, 11, 12]}
          sparkColor="#3B82F6"
          delay={0.15}
        />
      </section>

      {/* Tabs */}
      <Tabs defaultValue="9box">
        <TabsList>
          <TabsTrigger value="9box">9-Box Grid</TabsTrigger>
          <TabsTrigger value="roles">Critical Roles</TabsTrigger>
          <TabsTrigger value="bench">Bench Strength</TabsTrigger>
        </TabsList>

        <TabsContent value="9box">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Performance × Potential Matrix</CardTitle>
                <CardDescription>
                  12 employees calibrated · Click any avatar to view profile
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

        <TabsContent value="roles">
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

        <TabsContent value="bench">
          <Card>
            <CardContent className="py-12">
              <div className="text-center text-fg-muted">
                <GitBranch className="h-8 w-8 mx-auto mb-3 text-fg-subtle" strokeWidth={1.5} />
                <p className="text-sm">Bench strength view coming soon.</p>
                <p className="text-xs text-fg-subtle mt-1">
                  Visualize depth charts and successor pools by leadership tier.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
