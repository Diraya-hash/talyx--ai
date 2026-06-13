"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { learningHoursTrend } from "@/lib/mock-data";

export function LearningHoursChart() {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart
        data={learningHoursTrend}
        margin={{ top: 8, right: 8, left: -8, bottom: 0 }}
      >
        <defs>
          <linearGradient id="hoursGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="2 4" vertical={false} />
        <XAxis
          dataKey="month"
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
        <Tooltip
          cursor={{ stroke: "var(--chart-cursor)", strokeWidth: 1, strokeDasharray: "4 4" }}
        />
        <Area
          type="monotone"
          dataKey="target"
          stroke="var(--chart-2)"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          fill="transparent"
          name="Target"
        />
        <Area
          type="monotone"
          dataKey="hours"
          stroke="var(--chart-1)"
          strokeWidth={2}
          fill="url(#hoursGrad)"
          name="Hours"
          activeDot={{ r: 4, strokeWidth: 0, fill: "var(--chart-1)" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
