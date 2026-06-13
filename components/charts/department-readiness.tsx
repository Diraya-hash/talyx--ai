"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { departmentReadiness } from "@/lib/mock-data";

export function DepartmentReadinessChart() {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart
        data={departmentReadiness}
        margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
        barCategoryGap={20}
      >
        <CartesianGrid strokeDasharray="2 4" vertical={false} />
        <XAxis
          dataKey="dept"
          axisLine={false}
          tickLine={false}
          tick={{ fontSize: 11 }}
          stroke="var(--chart-axis)"
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={{ fontSize: 11 }}
          stroke="var(--chart-axis)"
        />
        <Tooltip cursor={{ fill: "var(--chart-grid)" }} />
        <Bar dataKey="ready" stackId="a" fill="var(--chart-1)" radius={[0, 0, 0, 0]} />
        <Bar dataKey="gap" stackId="a" fill="var(--chart-gap)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
