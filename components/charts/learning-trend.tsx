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
import { learningCompletionTrend } from "@/lib/mock-data";

export function LearningTrendChart() {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart
        data={learningCompletionTrend}
        margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
      >
        <defs>
          <linearGradient id="completionGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7C3AED" stopOpacity={0.3} />
            <stop offset="100%" stopColor="#7C3AED" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="targetGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.1} />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="2 4" />
        <XAxis
          dataKey="month"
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
          domain={[50, 100]}
        />
        <Tooltip
          cursor={{ stroke: "#2A2D35", strokeWidth: 1, strokeDasharray: "4 4" }}
        />
        <Area
          type="monotone"
          dataKey="target"
          stroke="#3B82F6"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          fill="url(#targetGrad)"
          name="Target"
        />
        <Area
          type="monotone"
          dataKey="completion"
          stroke="#7C3AED"
          strokeWidth={2}
          fill="url(#completionGrad)"
          name="Completion"
          activeDot={{ r: 4, strokeWidth: 0, fill: "#7C3AED" }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
