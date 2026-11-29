# TALYX — Talent. Performance. Development.

An integrated talent intelligence and performance management platform. Performance,
learning needs analysis (LNA), talent management, succession planning and individual
development plans (IDPs) run on one shared data model: one employee record, one position
record, one competency framework. An explainable intelligence layer connects them.

What is functional, what is still sample data, and what is still open:
[`docs/IMPLEMENTATION-MATRIX.md`](docs/IMPLEMENTATION-MATRIX.md).

## Stack

- **Next.js 14** (App Router) + **TypeScript** (strict), existing TALYX UI and design tokens
- **PostgreSQL** with **Drizzle ORM** and versioned SQL migrations (`db/migrations`)
- **Zod** validation at every service boundary
- Session authentication (scrypt password hashes, hashed session tokens, httpOnly cookies)
- Arabic (RTL) and English (LTR) with typed dictionaries; light / dark / system themes
- **Vitest** (unit + Postgres integration) and a Playwright browser check (`scripts/e2e.mjs`)

## Run locally

```bash
cp .env.example .env.local      # point DATABASE_URL at a Postgres 14+ database
npm install
npm run db:migrate
npm run db:seed                 # demo tenant; add -- --reset to wipe and recreate
npm run dev                     # http://localhost:3000 → /login
```

The seed prints the demo password (default `TalyxDemo!2026`, override with
`SEED_PASSWORD`). Every demo employee can sign in. Useful accounts:

| Account | Role | What to look at |
|---|---|---|
| `yousef.al.harbi@demo.talyx.local` | HR Business Partner | Calibration, talent decisions, succession, LNA approval |
| `layla.hassan@demo.talyx.local` | Manager (VP Operations) | Manager assessments, team IDPs, individual LNA |
| `khalid.mansour@demo.talyx.local` | Manager (reference case) | His own IDP; reviews for his supervisors |
| `reem.al.qahtani@demo.talyx.local` | Employee | Self-assessment, own development plan |
| `admin@demo.talyx.local` | Administrator | Administration console (`/admin`), users and audit trail |

## Optional: AI assistant

Set `ANTHROPIC_API_KEY` (server environment only) to enable `/assistant`. Model, effort, tool rounds
and the hourly per-user limit are configurable; see `.env.example` and [`docs/AI.md`](docs/AI.md).
Without a key the page says the assistant is not configured.

## Verify

```bash
npm run typecheck
npm test                        # unit + integration (needs TEST_DATABASE_URL; the test DB is wiped)
npm run build
BASE_URL=http://localhost:3000 node scripts/e2e.mjs   # against a running, freshly seeded server
```

## Architecture

```
app/                     routes: server components read through services; forms post to /api/v1
  api/v1/[...path]       versioned JSON API (one route table: server/api/router.ts)
  api/auth/*             login / logout;  api/locale  language switch
components/              existing TALYX UI kit + workflow components (ApiForm, ApiButton, recommendations)
db/schema.ts             relational model for all five domains (42 tables)
db/migrations/           generated SQL migrations (drizzle-kit)
db/seed-demo.ts          demo tenant, built by running the real workflows through the services
domain/                  pure business rules, no I/O (scoring, 9-box, readiness, 70-20-10, intelligence)
server/services/         use cases: authorization, validation, persistence, audit; one file per domain
server/rbac.ts           permission matrix + reporting-line scoping + separation of duties
server/audit.ts          audit trail, written in the same transaction as each change
lib/i18n/                en / ar dictionaries (Arabic must match the English shape; enforced by tests)
tests/                   unit/ (rules, i18n, router) and integration/ (workflows, tenancy, API)
```

**Layering.** `domain/` holds the business rules and is unit-tested in isolation.
`server/services/` composes rules with persistence and is the only place that writes data.
Every service call takes the caller context (`Ctx`), checks the permission and the
reporting-line scope, validates input with Zod, writes inside a transaction, and records an
audit entry. Pages and the API are thin adapters over the services.

**Security model.**
- Roles: `admin`, `hrbp`, `manager`, `employee` (from the membership, never from the browser).
- Scope: HR and admin see the organization; managers see their direct and indirect reports;
  employees see themselves. Talent and succession data are never shown to their subject.
- Separation of duties: nobody approves a decision they proposed (talent assessments, pool
  nominations, successor nominations, LNA analyses, IDPs, their own review).
- Tenancy: every row carries `org_id`; every query is scoped to the caller's organization.
- API writes require a same-origin `Origin` header; cookies are `SameSite=Lax` and `httpOnly`.
- Security headers (CSP, frame denial, nosniff, referrer and permissions policy) in `next.config.js`.

## Design system

The existing TALYX identity is unchanged: the Draya light theme (cream, deep teal, mint) and
the executive dark theme, Geist typography (IBM Plex Sans Arabic as the Arabic fallback),
Radix primitives, and the existing cards, badges, buttons and 9-box. New screens use the
same tokens. Components use logical CSS properties (`ms-`, `ps-`, `start-`, `border-e`…) so
layouts mirror correctly in Arabic; a test rejects physical left/right classes.
