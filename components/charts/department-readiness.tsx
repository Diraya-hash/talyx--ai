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
          stroke="#5C5F69"
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={{ fontSize: 11 }}
          stroke="#5C5F69"
        />
        <Tooltip cursor={{ fill: "rgba(255,255,255,0.02)" }} />
        <Bar dataKey="ready" stackId="a" fill="#7C3AED" radius={[0, 0, 0, 0]} />
        <Bar dataKey="gap" stackId="a" fill="#1F2228" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
