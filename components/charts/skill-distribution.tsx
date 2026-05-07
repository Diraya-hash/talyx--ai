"use client";

import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { skillCategoryDistribution } from "@/lib/mock-data";

export function SkillDistributionChart() {
  const total = skillCategoryDistribution.reduce((s, d) => s + d.value, 0);

  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie
            data={skillCategoryDistribution}
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={84}
            paddingAngle={2}
            dataKey="value"
            stroke="none"
          >
            {skillCategoryDistribution.map((entry, i) => (
              <Cell key={i} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip />
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        <div className="text-2xl font-semibold tracking-tightest text-fg leading-none">
          {total}%
        </div>
        <div className="text-[10px] uppercase tracking-[0.14em] text-fg-subtle font-semibold mt-1">
          Coverage
        </div>
      </div>
    </div>
  );
}

export function SkillDistributionLegend() {
  return (
    <ul className="space-y-2.5">
      {skillCategoryDistribution.map((item) => (
        <li key={item.name} className="flex items-center justify-between text-[12px]">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: item.color }}
            />
            <span className="text-fg-muted">{item.name}</span>
          </div>
          <span className="font-mono text-fg">{item.value}%</span>
        </li>
      ))}
    </ul>
  );
}
