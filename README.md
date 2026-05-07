# TALYX AI — Talent Intelligence Platform

A premium AI-powered Talent Management platform built with Next.js 14, TypeScript, Tailwind CSS, Framer Motion, and Recharts. Dark-mode first, AI-startup aesthetic, inspired by Linear, Notion, and Deel.

## Stack

- **Framework**: Next.js 14 (App Router) + TypeScript (strict)
- **Styling**: Tailwind CSS with custom design tokens + `tailwindcss-animate`
- **Components**: Radix UI primitives + custom shadcn-style component library
- **Animations**: Framer Motion (page transitions, staggered reveals, layout animations)
- **Charts**: Recharts (area, bar, donut) — fully themed for dark mode
- **Icons**: Lucide React
- **Typography**: Geist (display + body), Geist Mono (numerics)

## Design System

Dark-first palette tuned for executive dashboards:

| Token | Hex | Usage |
|-------|-----|-------|
| `bg.DEFAULT` | `#08090B` | Page background |
| `bg.surface` | `#0E0F12` | Cards |
| `bg.elevated` | `#16181D` | Hover / elevated cards |
| `bg.border` | `#1F2228` | Hairlines |
| `fg.DEFAULT` | `#E8E9ED` | Primary text |
| `fg.muted` | `#9396A1` | Secondary text |
| `accent.DEFAULT` | `#7C3AED` | Violet primary accent (CTAs, AI moments) |
| `success / warning / danger / info` | — | Semantic status colors |

Atmospheric details: radial violet glow at top, hairline grid backgrounds for AI-themed surfaces, `glow-border` utility for premium accents, custom dark-tuned scrollbars and Recharts theming.

## Project Structure

```
talyx-ai/
├── app/
│   ├── layout.tsx                  # Root layout, dark mode, fonts
│   ├── page.tsx                    # Redirects to /dashboard
│   ├── globals.css                 # Tailwind + dark theme + chart theming
│   ├── dashboard/page.tsx
│   ├── lna/page.tsx
│   ├── succession/page.tsx
│   ├── talent/page.tsx
│   └── development/page.tsx
├── components/
│   ├── layout/
│   │   ├── app-shell.tsx           # Page wrapper
│   │   ├── sidebar.tsx             # Persistent left nav (Linear-style)
│   │   └── topbar.tsx              # Top bar with Ask AI CTA
│   ├── ui/                         # shadcn-style primitives
│   │   ├── button.tsx              # CVA variants
│   │   ├── card.tsx
│   │   ├── badge.tsx               # Semantic variants
│   │   ├── progress.tsx            # Radix-based
│   │   ├── tabs.tsx                # Radix-based
│   │   ├── avatar.tsx
│   │   └── sparkline.tsx           # Inline SVG sparkline
│   ├── dashboard/
│   │   ├── stat-card.tsx           # KPI with sparkline + delta
│   │   └── ai-insights-card.tsx    # Distinctive AI panel
│   ├── charts/
│   │   ├── learning-trend.tsx      # Area chart
│   │   ├── skill-distribution.tsx  # Donut + legend
│   │   └── department-readiness.tsx # Stacked bar
│   └── succession/
│       ├── nine-box-grid.tsx       # 9-box matrix with tooltips
│       └── critical-roles-list.tsx # Successor pipeline
├── lib/
│   ├── utils.ts                    # cn() helper
│   └── mock-data.ts                # Employees, competencies, IDP, charts
├── tailwind.config.js
├── tsconfig.json
├── postcss.config.js
├── next.config.js
└── package.json
```

## Pages

### `/dashboard`
Executive overview: KPI cards with sparklines, AI insights panel with live dot, learning trend area chart, skill coverage donut, department readiness stacked bars, high-potential talent list with progress bars.

### `/lna` — Learning Needs Analysis
Three-step animated flow: Role → Assess → Results. AnimatePresence transitions. Live gap calculation, prioritized results list, AI-themed CTA to generate IDP.

### `/succession` — Succession Planning
Tabbed: **9-Box Grid** (performance × potential matrix with hover tooltips on every employee), **Critical Roles** (successor pipeline with readiness levels and match %), **Bench Strength** placeholder.

### `/talent` — Talent Management
Talent Pools cards (Future Leaders, Technical Specialists, Emerging, Critical Retention), filterable employee directory with All / HiPos / At Risk / Ready Now tabs, sortable table with inline progress bars.

### `/development` — Talent Development
IDP overview: stats strip, AI recommendation banner, expandable goal cards with click-to-cycle status badges, 70:20:10 method breakdown for each goal.

## Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Notable Patterns

- **Active sidebar indicator** uses Framer Motion's `layoutId` for smooth animation between routes
- **9-Box Grid** uses Radix Tooltip for accessible employee previews
- **Charts** are fully themed — Recharts CSS variables overridden in `globals.css` for dark mode
- **Status cycling** on goal cards (click badge → not_started → in_progress → completed)
- **AI panels** use `glow-border` utility — gradient masking technique for premium feel
- **Sparklines** are inline SVG, not Recharts — keeps KPI cards lightweight

## Replacing Mock Data

All mock data lives in `lib/mock-data.ts`. The TypeScript types (`Employee`, `Competency`, `CriticalRole`, `DevelopmentGoal`) define the API contract. Drop-in replace with `fetch()` or Server Components.

## Deploy

Optimized for Vercel. `npm run build` produces a static-prerendered output where possible.
