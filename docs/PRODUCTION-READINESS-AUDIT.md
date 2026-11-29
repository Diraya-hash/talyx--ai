# TALYX: Technical Acceptance and Production Readiness Audit

| | |
|---|---|
| Repository | `Diraya-hash/talyx--ai` |
| Branch | `claude/talyx-enterprise-foundation` |
| Audited commit | `b583553` (verified on the remote with `git ls-remote`) |
| Audit date | 2026-11-29 |
| Method | Code inspection; independent re-runs of typecheck, unit/integration tests, production build and browser suite; migrations applied to a new empty PostgreSQL 16 database (`talyx_audit`); executable probes against the real services on that database. No application code was changed; no Anthropic API calls were made; the existing development database was not touched. |

Classifications: **PASS**, **PASS WITH CONDITIONS**, **NEEDS IMPROVEMENT**, **FAIL**, **NOT VERIFIED**.
Severity: Critical / High / Medium / Low.

---

## A. Executive Summary

The Phase 2 implementation is real, not decorative. Every module reads and writes PostgreSQL through
permission-checked services; no page or workflow depends on mock data; all 121 automated tests,
41 browser checks, the TypeScript check and the production build pass when re-run independently.
The core performance → LNA → IDP → talent → succession chain works end to end on persisted data.

The audit found defects that block production use, chiefly:

1. **Cross-tenant references are accepted on write (High).** 13 create/update operations accept ids
   belonging to another organization (departments, positions, competencies, cycles, learning paths).
   A probe showed organization B's directory then displaying organization A's department name.
2. **Framework and ORM versions with published vulnerabilities (High).** Next.js 14.2.5 has a
   *critical* advisory set (including the middleware authorization bypass); drizzle-orm, zod,
   postcss and others have high advisories. The bypass was probed and is **not exploitable here**
   because every page and API call re-validates the session, but the versions must be patched.
3. **AI human-review safeguard is incomplete (High).** Recommendations built on succession or
   talent-pool data obtained through the `run_report` or `employee_insights` tools are *not* forced to
   "requires human review", contrary to the stated requirement.
4. **No production operations baseline (High).** No CI pipeline, health check, structured logging,
   monitoring, backup procedure, email delivery or deployment definition exists in the repository.

**Verdict: READY FOR STAGING** (single demo tenant, not exposed to the internet until dependencies are
patched). **Not ready for production** until the Critical/High items in section I are closed.

---

## B. Verified Implementation Status

| Area | Classification | Evidence |
|---|---|---|
| Repository integrity | **PASS** | Branch `claude/talyx-enterprise-foundation`, working tree clean (`git status --porcelain` empty), local `HEAD` = remote `b583553`, upstream tracking set. 8 commits above `main` (`034da36`, unchanged): 3 Phase 1 + 5 Phase 2. Phase 1 → HEAD: 140 files changed. |
| Enterprise configuration (P1) | **PASS WITH CONDITIONS** | `/admin` tabs backed by `server/services/config.ts`; changes affect logic (tested in `tests/integration/admin.test.ts`: category re-typing, rating-scale bounds, requirements → gaps, manager → visibility, termination → deactivation). Condition: cross-tenant reference checks missing in several config writes (C-1). |
| Enterprise user management (P6) | **PASS WITH CONDITIONS** | `server/services/users.ts`, `server/auth/session.ts`: invitations, reset, role change, deactivation, last-admin guard, lockout, session list/revoke (tested). Conditions: no email delivery; SSO not built; lockout weaknesses (C-4, C-5). |
| Learning & development (P3) | **PASS WITH CONDITIONS** | `server/services/learning.ts`; catalogue, paths, enrollments, 4-level evaluation, effectiveness, recommendations; IDP completion sync tested. Condition: learner self-attestation closes the linked IDP action (E-1). |
| Talent intelligence (P2) | **PASS WITH CONDITIONS** | `server/services/talent.ts`, `talent-intel.ts`; evidence required, sessions, segmentation, critical talent, career paths, moves, pool risk (tested). Condition: decisions may be taken outside a review session (E-3). |
| Reports & analytics (P4) | **PASS** | `server/services/reports.ts`: 24 reports, scoped; figures checked against records in `tests/integration/reports.test.ts`; demo vs live labelling from `organizations.is_demo`; CSV route `app/api/reports/[key]/route.ts` re-checks session and permission. |
| AI assistant (P5) | **NEEDS IMPROVEMENT** | `server/ai/assistant.ts`, `server/ai/tools.ts`. Architecture is sound (server-side, role-filtered tools over scoped services, citation registry), but safeguards have gaps (F-1 … F-5). Live model quality **NOT VERIFIED** (no API key; no live calls by instruction). |
| No reliance on mock/sample data | **PASS** | `lib/mock-data.ts`, `lib/assistant.ts`, `lib/reports.ts` and legacy chart components are deleted; `grep` finds no remaining import. Demo tenant is seeded through the services and labelled. |

---

## C. Security Findings

| ID | Finding | Class. | Severity |
|---|---|---|---|
| C-1 | Cross-tenant references accepted on write | **FAIL** | High |
| C-2 | Vulnerable framework/library versions | **FAIL** | High |
| C-3 | No database-level Row-Level Security | **PASS WITH CONDITIONS** | Medium |
| C-4 | Login lockout can be used to lock out a victim; per-IP limit spoofable | **NEEDS IMPROVEMENT** | Medium |
| C-5 | Anonymous "forgot password" revokes admin-issued reset links; endpoint not rate-limited | **NEEDS IMPROVEMENT** | Low |
| C-6 | Missing HSTS; CSP allows `'unsafe-inline'` scripts | **NEEDS IMPROVEMENT** | Low |
| C-7 | Security events not in the audit trail; audit rows mutable; no retention | **NEEDS IMPROVEMENT** | Medium |
| C-8 | Session lifetime and hygiene | **PASS WITH CONDITIONS** | Low |
| C-9 | Authentication and password storage | **PASS** | — |
| C-10 | Server-side RBAC, reporting-line scope, separation of duties | **PASS** | — |
| C-11 | CSRF, SQL injection, XSS | **PASS** | — |
| C-12 | API endpoint authorization | **PASS WITH CONDITIONS** | — |

**C-1 Cross-tenant references accepted on write. FAIL / High.**
Evidence: probe run as an admin of a second organization against the services (scratch script, not committed). All of the following were **ACCEPTED** with ids from organization A:
`org.createPosition` (departmentId), `org.createEmployee` (departmentId, positionId), `org.createDepartment` (parentId), `config.updateEmployee` (departmentId), `config.updatePosition` (departmentId), `lna.createAnalysis` (departmentId), `lna.addGap` (competencyId), `performance.giveFeedback` (competencyId), `idp.addObjective` (competencyId), `talent-intel.createReviewSession` (departmentId, cycleId), `learning.createPath` (targetPositionId), `learning.enroll` (pathId), `performance.createGoal` (department goal departmentId). Afterwards `org.listEmployees` for organization B returned organization A's department name ("Executive").
Root cause: foreign keys reference single-column primary keys, so the database cannot ensure the referenced row has the same `org_id`; these services do not check it. `tests/integration/security.test.ts` covers read isolation only.
Business impact: tenant boundary breach for integrity and limited data disclosure (names of referenced records appear in the other tenant's screens and reports). Exploitation needs an authenticated user and a foreign UUID (random v4, not exposed across tenants), which lowers likelihood but not severity for a multi-tenant HR product.
Remediation: validate every referenced id against `ctx.orgId` in the services (a shared `assertInOrg(table, id)` helper); add composite foreign keys `(org_id, id)` for the main references as defence in depth; add write-side tenancy tests for every endpoint that accepts an id.

**C-2 Vulnerable versions. FAIL / High.**
Evidence: `npm audit --omit=dev` → 1 critical, 5 high: `next@14.2.5` (critical: authorization bypass, cache poisoning, image-optimizer and Server Actions DoS, SSRF via middleware redirect); `drizzle-orm@0.36.4` (high: SQL injection via improperly escaped identifiers, < 0.45.2); `zod@3.23.8` (high: memory exhaustion); `postcss`, `nanoid`, `source-map-js`. Full tree: 3 critical, 7 high, 9 moderate.
Mitigation verified: requests with `x-middleware-subrequest` (the bypass vector) still got `307 → /login` for pages and `401` for `/api/v1/*`, because `server/web.ts:requireCtx` and `server/api/router.ts:dispatch` re-validate the session against the database. TALYX passes no user-controlled SQL identifiers to drizzle.
Business impact: known-vulnerable components fail most security reviews and some are exploitable for DoS regardless of the application's own checks.
Remediation: upgrade Next.js to a patched release line, drizzle-orm ≥ 0.45.2, zod to a patched release, re-run the full suite; add `npm audit` to CI.

**C-3 No PostgreSQL Row-Level Security. PASS WITH CONDITIONS / Medium.**
Evidence: isolation is enforced in services (`eq(x.orgId, ctx.orgId)` throughout `server/services/*`; read isolation tested in `security.test.ts`). No `CREATE POLICY` in `db/migrations/*`. The application connects with a single database role.
Implication: one missed filter (as C-1 shows for writes) is a cross-tenant defect with no second line of defence. Acceptable for a single-tenant deployment; for multi-tenant SaaS, RLS keyed on a per-transaction `app.org_id` setting (or one database/schema per tenant) is strongly recommended.

**C-4 Lockout abuse and IP spoofing. NEEDS IMPROVEMENT / Medium.**
Evidence: `server/auth/session.ts:login`: 5 failures per email in 15 minutes lock the account for anyone, including the owner (`admin.test.ts` "locks an email out after repeated failures"). `server/mail.ts:requestMeta` takes the *first* `X-Forwarded-For` value, which clients can set, so the 30-per-IP limit can be evaded.
Impact: an attacker can keep a known user (e.g. an HR administrator) locked out; distributed guessing is only bounded by the per-email limit.
Remediation: progressive delays or CAPTCHA instead of hard lockout; take the client IP from the hop appended by the trusted proxy (configurable trusted-proxy count); alert on lockouts.

**C-5 Forgot-password side effects. NEEDS IMPROVEMENT / Low.**
Evidence: probe: an admin-issued reset link became invalid after an anonymous `requestPasswordReset` for the same email (`issueToken` revokes earlier unused tokens of the kind). `app/api/auth/forgot/route.ts` has no rate limit.
Remediation: rate-limit per email/IP; do not revoke admin-issued tokens from anonymous requests.

**C-6 Headers. NEEDS IMPROVEMENT / Low.**
Evidence: `next.config.js` sets CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (verified with `curl -I`), but no `Strict-Transport-Security`, and `script-src 'self' 'unsafe-inline'`.
Remediation: add HSTS (or enforce at the edge); move to nonce-based CSP.

**C-7 Audit trail completeness. NEEDS IMPROVEMENT / Medium.**
Evidence: business writes are audited in the same transaction (`server/audit.ts`; verified by tests). Sign-in success/failure, logout and lockouts are recorded only in `login_attempts`, not `audit_logs`. `audit_logs` can be updated/deleted by the application role; no retention policy. Failed AI calls are not audited (F-4).
Remediation: audit authentication events; revoke UPDATE/DELETE on `audit_logs` from the application role (append-only) or ship to external immutable storage; define retention.

**C-8 Sessions. PASS WITH CONDITIONS / Low.**
Evidence: 32-byte random tokens, only SHA-256 stored, `httpOnly`, `SameSite=Lax`, `Secure` in production (`app/api/auth/login/route.ts`); revoked on deactivation, termination, reset and password change (tested). Conditions: 12-hour absolute lifetime with no idle timeout; expired `sessions` and old `login_attempts` rows are never purged (no cleanup job found).

**C-9 Authentication and passwords. PASS.**
`server/auth/password.ts`: scrypt (N=16384, r=8, p=1, 16-byte salt, 64-byte key) with `timingSafeEqual`; unknown emails verified against a dummy hash to equalise timing; password policy ≥10 chars with letters and digits (`users.ts:passwordSchema`); invitation/reset tokens single-use, hashed, 7 days / 1 hour (tested).

**C-10 RBAC and separation of duties. PASS.**
`server/rbac.ts` permission matrix plus `assertEmployeeAccess` (reporting line via recursive CTE) and `assertNotSelfApproval`. Verified by tests: employees blocked from talent/succession/calibration/analytics; managers limited to their line; HR cannot approve what HR proposed (talent assessment, LNA analysis, pool nomination), nobody approves their own IDP or finalizes their own review; mutation test in Phase 1 showed tests fail when the guard is disabled.

**C-11 CSRF / SQLi / XSS. PASS.**
CSRF: state-changing `/api/*` requires a matching `Origin` (`router.ts:sameOrigin`; tested 403 cross-origin) plus `SameSite=Lax`. SQLi: all queries via drizzle parameters; the only `sql.raw` is the seed/test `TRUNCATE` with names from `pg_tables`. XSS: React escaping; no `dangerouslySetInnerHTML` (grep); assistant output rendered as text; source links come from the server registry only.

**C-12 API authorization. PASS WITH CONDITIONS.**
All `/api/v1/*` routes go through one table (`server/api/router.ts`) with session resolution; every handler calls a service that performs its own permission check (inspected). Probed: 401 without session, 403 cross-origin, 404 unknown route, 422 validation. Condition: there is no per-endpoint authorization test matrix, and C-1 shows that authorization does not include reference ownership.

---

## D. Database Findings

| ID | Finding | Class. | Severity |
|---|---|---|---|
| D-1 | Migrations apply cleanly to an empty database, in order | **PASS** | — |
| D-2 | Schema/migration drift | **PASS** | — |
| D-3 | Table count differs from the brief (55, not 42) | **PASS** (informational) | — |
| D-4 | Referential integrity and delete behaviour | **PASS WITH CONDITIONS** | Medium |
| D-5 | Tenant-consistency of references | **FAIL** (see C-1) | High |
| D-6 | Unused `approvals` table | **NEEDS IMPROVEMENT** | Low |
| D-7 | Unbounded operational tables | **NEEDS IMPROVEMENT** | Low |
| D-8 | Query patterns at scale | **NEEDS IMPROVEMENT** | Medium |

- **D-1:** `scripts/migrate.ts` on a new database applied `0000_foundation` → `0004_demo_flag` (5 rows in `drizzle.__drizzle_migrations`). Migration `0001` contains a data backfill (categories, proficiency labels, default rating scale) that is safe on empty and populated databases.
- **D-2:** `drizzle-kit generate` against a copy of the migrations reported "No schema changes": `db/schema.ts` and the SQL are in sync.
- **D-3:** 55 tables: 42 from Phase 1 plus 13 from Phase 2 (`user_tokens`, `login_attempts`, `competency_categories`, `proficiency_levels`, `rating_scales`, `learning_activities`, `learning_paths`, `learning_path_items`, `enrollments`, `activity_completions`, `training_evaluations`, `talent_review_sessions`, `employee_moves`).
- **D-4:** 176 foreign keys (101 `CASCADE`, 69 `SET NULL`, 6 `RESTRICT`), 104 indexes, unique constraints on natural keys (employee number/email per org, competency code per org, one review per cycle and employee, one nomination per plan and employee, one active plan per position, etc.). Only 4 id-like columns lack FKs, all intentionally polymorphic (`audit_logs.entity_id`, `approvals.entity_id`, `idp_objectives.source_ref`, `enrollments.source_ref`). Condition: `CASCADE` from `organizations` and `employees` means deleting an employee row erases their reviews, assessments and audit context; the application never deletes employees (it terminates them), but there is no database guard against a manual delete. Recommend `RESTRICT` on `employees` deletion for history tables or a documented data-retention/erasure procedure (also needed for privacy requests).
- **D-6:** `approvals` is created but never written (0 rows after a full seed; no service references). Approvals are recorded per entity instead (decided_by/decided_at + audit). Remove or adopt it.
- **D-7:** `sessions`, `login_attempts`, `user_tokens` grow without cleanup.
- **D-8:** Several analytics compute per employee in loops (`positionFit`/`latestFinalizedReview` per person in `server/ai/tools.ts:department_competency_gaps`, `high_performers_with_development_needs`, `lna.generateGaps` departmental scope, `learning.programEffectiveness`). Fine for the 14-person demo; expect slow responses at thousands of employees. No load test exists (**NOT VERIFIED**).

---

## E. Business Logic Findings

| ID | Check | Class. | Severity |
|---|---|---|---|
| E-0 | End-to-end chain Performance → LNA → IDP → Talent → Succession on persisted data | **PASS** | — |
| E-1 | Learning completion closes the linked IDP action on learner self-attestation | **NEEDS IMPROVEMENT** | Medium |
| E-2 | Root-cause analysis separates capability gaps from barriers | **PASS** | — |
| E-3 | Talent decisions can be taken outside a review session | **PASS WITH CONDITIONS** | Low |
| E-4 | Succession readiness evidence is a 15-character minimum | **PASS WITH CONDITIONS** | Low |
| E-5 | Reports reflect actual records | **PASS** | — |
| E-6 | Non-functional UI affordances in the shell | **NEEDS IMPROVEMENT** | Low |

- **E-0 (verified by tests and seed execution):** finalized manager ratings write dated competency assessments (`performance.ts:submitManagerAssessment`); `lna.generateGaps` derives gaps from position requirements, finalized reviews and KPI shortfalls with evidence pointers; approved individual interventions are carried into IDPs (`lna.carryInterventionToIdp`); talent assessments take performance from the finalized review (never typed in) and require evidence per criterion and approval by someone other than the assessor; succession nominations require evidence, approval by a different person and keep readiness history; recommendations and learning suggestions read the same records. The seed itself executes the whole chain through the services.
- **E-1:** `learning.completeActivity` lets the learner mark every activity (including assessments, with a self-entered score) complete; `finishEnrollment` then sets the linked `development_actions` row to `completed` with generated evidence text. Verified in `learning.test.ts` ("an IDP action can be delivered through an enrollment…"). Impact: the IDP rule "completion requires evidence" is satisfied by self-attestation. Remediation: require manager/HR confirmation for required assessments, or for completion of IDP-linked enrollments.
- **E-2:** `domain/lna.ts:suggestInterventions` and `INTERVENTIONS_BY_CAUSE`; `lna.proposeIntervention` refuses interventions until a cause is documented and refuses ones that address no documented cause (tested: training refused for a process-only cause); learning recommendations mark training "not indicated" for barrier causes (tested).
- **E-3:** probe: `talent.decideTalentAssessment` without `sessionId` was accepted. Sessions are available but not mandatory. If policy requires calibration in a review meeting, enforce it (configurable).
- **E-4:** probe: readiness re-assessment accepted with "ok ok ok ok ok." (`domain/succession.ts:assertReadinessEvidence` checks length only). Consider structured evidence (linked assessment, review or project) for "ready now".
- **E-5:** `reports.test.ts` compares report figures with direct table counts (root causes, unaddressed interventions, review totals, coverage).
- **E-6:** `components/layout/topbar.tsx` "Ask AI ⌘J" button and notification bell, sidebar search and "Support" (`#support`) do nothing. Not data-related, but they present features that do not exist.

---

## F. AI Assistant Findings

All tests used a scripted model (`tests/integration/assistant.test.ts` and an audit probe); **no live API call was made**.

| ID | Check | Class. | Severity |
|---|---|---|---|
| F-0 | SDK integration and key handling | **PASS** | — |
| F-0b | Role-aware tools over scoped services | **PASS** | — |
| F-1 | Human review not forced for talent/succession data from `run_report` / `employee_insights` | **FAIL** | High |
| F-2 | Unsourced summary, inferences and recommendations are retained | **NEEDS IMPROVEMENT** | Medium |
| F-3 | No request timeout or overall deadline | **NEEDS IMPROVEMENT** | Medium |
| F-4 | Failed calls not audited and not counted by the rate limit; limit is racy | **NEEDS IMPROVEMENT** | Medium |
| F-5 | Prompt-injection exposure | **PASS WITH CONDITIONS** | Medium |
| F-6 | Answer quality and refusal behaviour against a live model | **NOT VERIFIED** | — |

- **F-0:** `@anthropic-ai/sdk@1.14.0`, `client.beta.messages.create` with `model` from `TALYX_AI_MODEL` (default `claude-opus-5-5`), server-side refusal fallbacks, structured output schema. `ANTHROPIC_API_KEY` is read only in `server/ai/assistant.ts:aiConfig`; the only client import of that module is `import type` (`app/assistant/chat.tsx`), and a search of `.next/static` found no key, token prefix, password hash or demo password.
- **F-0b:** `server/ai/tools.ts:buildTools` filters tools by permission; each tool calls the scoped services with the caller's context. Tested: employees are not offered talent/succession tools and calls to them fail; a manager's aggregate tool output covers only their line.
- **F-1:** probe: a recommendation citing the `vacancy_risk` report (succession) and one citing `employee_insights` output that contained `consider_talent_pool` and `succession_gap` rules both came back with `requires_human_review: false`. Cause: `run_report` and `employee_insights` are declared `sensitive: false` and their sources have kinds `report`/`employee`, which are not in `SENSITIVE_KINDS`. Impact: the explicit requirement "sensitive talent and succession decisions must always require human review" is not enforced in code on these paths (the system prompt still asks the model to flag them). Remediation: mark both tools sensitive (or make sensitivity depend on the report domain / returned rule types) and add tests.
- **F-2:** probe: a summary with an invented statistic ("Turnover will rise 30% next year."), an inference with no sources and a recommendation whose only citation was invalid were all returned. Only `data` items are filtered. Also, a valid citation proves the source exists, not that the statement matches it. Remediation: drop or visibly flag uncited inferences/recommendations; generate the summary from verified data or label it as model text; consider spot-check validation of numbers against tool output.
- **F-3:** no `timeout`/`maxRetries` passed to the SDK (`assistant.ts:defaultCreate`): the SDK default (10 minutes, 2 retries) applies per call, up to `TALYX_AI_MAX_TOOL_ROUNDS` (default 8) calls, inside one HTTP request. Remediation: per-call timeout, overall deadline, streaming or background processing.
- **F-4:** probe with an unreachable provider: the error surfaced as `APIConnectionError` → generic 500 to the client (safe), but no `ai.ask` audit row was written and the attempt did not count against `TALYX_AI_HOURLY_LIMIT`, so failing or slow calls can be repeated without limit. The limit is a count-then-call check (concurrent requests pass together). Remediation: write the audit row before the call (status updated after), count attempts, use an atomic counter.
- **F-5:** tool results include free text written by employees (feedback is not exposed, but justifications, evidence notes, analysis titles, action titles are). The model is told to treat it as data and has no write tools, so the worst case is a misleading answer, not an action; client-supplied `history.summary` strings are replayed as assistant turns (users can only mislead their own session). Remediation: delimit/escape free-text fields in tool output, keep tools read-only, and add adversarial evaluation cases.
- **F-6:** no evaluation set exists. Required before production: representative questions per role with expected facts, run against the configured model.

---

## G. Testing Results (independently re-run)

| Check | Result | Command / evidence |
|---|---|---|
| TypeScript | **PASS** | `npx tsc --noEmit` → no errors |
| Unit + integration | **PASS**: 121/121 (11 files; 47 unit, 74 integration; 24.5 s) | `npx vitest run` against the dedicated `talyx_test` database |
| Production build | **PASS** | `next build` → "Compiled successfully"; all routes server-rendered |
| Browser suite | **PASS**: 41/41 | `node scripts/e2e.mjs` against a production server on the new `talyx_audit` database |
| Migrations on empty DB | **PASS** | section D-1 |
| Dependency audit | **FAIL** | section C-2 |

Coverage assessment: **NEEDS IMPROVEMENT / Medium.** Tests do exercise business logic (domain rules, service workflows, permissions, separation of duties, report figures, AI loop) rather than only rendering. Gaps:
- No write-side tenant isolation tests (C-1 went undetected).
- No per-endpoint authorization matrix test over `server/api/router.ts`.
- No tests for the CSV route, `/api/auth/forgot`, `/api/locale`, or lockout from the HTTP layer.
- No accessibility scan in the TALYX browser suite, no load/performance tests, no migration test against a populated pre-Phase-2 snapshot.
- The browser suite mutates its database and assumes a fresh seed; it is not wired into CI.
- AI tests cannot measure answer quality (F-6).
- No CI pipeline at all: tests run only when someone runs them.

---

## H. Production Deployment Requirements

| Item | Status | Requirement |
|---|---|---|
| Runtime | Not defined | Node.js 20+ server running `next start` (or a container); the app is fully dynamic, so static hosting is not possible. No Dockerfile or platform config in the repo. |
| PostgreSQL | Required | PostgreSQL 14+ (tested on 16), TLS, `DATABASE_URL`; size the pool (`DATABASE_POOL_MAX`, default 10) to the platform; separate application role with least privilege; point-in-time recovery. |
| Environment variables | Documented in `.env.example` | `DATABASE_URL`, `DATABASE_POOL_MAX`, `NODE_ENV=production`; optional `ANTHROPIC_API_KEY`, `TALYX_AI_MODEL`, `TALYX_AI_EFFORT`, `TALYX_AI_MAX_TOOL_ROUNDS`, `TALYX_AI_HOURLY_LIMIT`; `SEED_PASSWORD` only for demo; `TALYX_DEMO=1` shows the demo hint on the login page. |
| Secret management | Not implemented | `DATABASE_URL` and `ANTHROPIC_API_KEY` from a secret manager, never in the repository or client bundle (verified absent from bundles); rotate on staff changes. |
| Deployment sequence | Manual | 1) back up the database; 2) `npm ci`; 3) `npm run db:migrate` (forward-only; no down migrations, so restore-from-backup is the rollback); 4) `npm run build`; 5) start; 6) smoke test (login, `/api/v1/employees`). Never run `db:seed -- --reset` in production (it truncates all tables; it refuses only when `NODE_ENV=production`). |
| Initial tenant | Not implemented | No organization-provisioning flow: the first organization and admin must be created by script/SQL (the seed creates only the demo tenant). |
| Backup and recovery | Not implemented | Automated daily backups plus PITR, encrypted, tested restore, documented RPO/RTO; required for HR records. |
| Logging and monitoring | Not implemented | Only `console.error` in `server/errors.ts:toErrorBody` and `server/mail.ts`. Need structured logs with request ids, error tracking, uptime/health endpoint (none exists), database metrics, alerting on lockouts, AI failures and 5xx rates. |
| Email | Not implemented | `server/mail.ts:mailConfigured()` returns `false`; invitations and resets rely on admins copying links. Needs a transactional provider (SMTP relay / SES / Microsoft Graph) with SPF/DKIM. |
| SSO | Not implemented | Design only (`docs/SSO.md`, OIDC relying party). |
| TLS / proxy | Not defined | Terminate TLS, set HSTS, overwrite `X-Forwarded-For` at the trusted proxy (C-4). |
| Data protection | Not defined | Data-retention and employee-data erasure procedure (D-4), DPA with the AI provider if the assistant is enabled, documented sub-processors. |

---

## I. Critical Risks and Blockers

| # | Blocker | Severity | Blocks |
|---|---|---|---|
| 1 | Cross-tenant references accepted on write (C-1, D-5) | High | Production (any multi-tenant use) |
| 2 | Vulnerable Next.js / drizzle / zod versions (C-2) | High | Internet exposure, production |
| 3 | AI human-review enforcement gap (F-1) | High | Enabling the AI assistant in production |
| 4 | No backups, monitoring, health check, CI (H) | High | Production |
| 5 | No email delivery; no tenant provisioning (H) | Medium | Production onboarding at scale |
| 6 | No RLS second line of defence (C-3) | Medium | Multi-tenant SaaS production |
| 7 | AI timeouts, failure auditing, unsourced content (F-2–F-4); live quality not evaluated (F-6) | Medium | Enabling the AI assistant in production |
| 8 | Lockout abuse / spoofable IP (C-4); learner self-attestation closes IDP actions (E-1); missing authentication audit (C-7) | Medium | Production |

Nothing found makes a staging deployment of the single demo tenant unsafe, provided it is not
publicly reachable until item 2 is fixed.

---

## J. Recommended Remediation Plan

**Phase R1: security blockers (before any internet exposure)**
1. Upgrade Next.js to a patched release line, drizzle-orm ≥ 0.45.2, zod and transitive packages; re-run all suites (C-2).
2. Add `assertInOrg` checks to all 13 write paths in C-1 and any other id-accepting input; add write-side tenancy tests for every router entry (C-1, G).
3. Add HSTS; trusted-proxy client IP; rate-limit `/api/auth/forgot`; stop anonymous requests revoking admin reset links (C-4–C-6).

**Phase R2: AI safeguards (before enabling the assistant)**
4. Treat `run_report` (talent/succession/performance reports) and `employee_insights` as sensitive; add tests (F-1).
5. Remove or flag uncited inferences/recommendations; constrain the summary (F-2).
6. SDK timeout + overall deadline; audit before calling; count attempts; atomic limit (F-3, F-4).
7. Build an evaluation set per role, including adversarial and injection cases; run it against the configured model with budget approval (F-5, F-6).

**Phase R3: operations (before production)**
8. CI pipeline: typecheck, tests, `npm audit`, build, browser suite on a disposable database.
9. Container/platform definition, health endpoint, structured logging, error tracking, alerts.
10. Managed PostgreSQL with PITR and a tested restore; documented deploy/rollback runbook.
11. Email provider integration through `server/mail.ts`; organization provisioning script/flow.
12. Authentication events in `audit_logs`; append-only audit permissions; retention policy; cleanup jobs for sessions, tokens and login attempts (C-7, C-8, D-7).

**Phase R4: hardening and scale**
13. PostgreSQL RLS or composite tenant FKs (C-3, D-5).
14. Manager confirmation for IDP-linked learning completion; configurable mandatory review sessions; structured readiness evidence (E-1, E-3, E-4).
15. Remove or wire the non-functional shell controls; drop or adopt `approvals` (E-6, D-6).
16. Load test with realistic headcount and remove per-employee query loops (D-8); SSO per `docs/SSO.md`.

---

## Verdict

**READY FOR STAGING.**

TALYX is a functioning, tested application whose core workflows genuinely run on persisted, permission-checked data, and it is suitable for a staging environment with the single demo tenant (kept off the public internet until the dependency upgrades in R1 are done). It is **not ready for production** because of the cross-tenant write defect, known-vulnerable framework versions, an incomplete AI human-review safeguard, and the absence of backups, monitoring, CI and email delivery. Re-audit after phases R1–R3.

---

### Audit artefacts

- The audit used a separate database, `talyx_audit` (fresh migrations + demo seed + a second probe organization). The development database `talyx_dev` and the repository's application code were not modified. `talyx_audit` can be dropped at any time.
- Probe scripts were run from a temporary scratch directory outside the repository and are not committed.

---

## Remediation: Phase 2.6 Security (2026-11-29)

Remediation of the security findings above, on branch `claude/talyx-enterprise-foundation` (not merged into `main`). Architecture and rationale: `docs/SECURITY-REMEDIATION.md`. The findings above are kept as originally written, as the audit record.

### Findings addressed

| ID | Original | Status after remediation | Summary |
|---|---|---|---|
| C-1 / D-5 | FAIL / High | **CLOSED** | All 13 audited cross-organization writes, plus the further paths found during remediation (SECURITY-REMEDIATION §1.3–1.4), now validate every client-supplied reference against `ctx.orgId`. Foreign and non-existent ids give an identical `422 invalid_reference` (employees: `404`). |
| C-2 | FAIL / High | **CLOSED** | Next 15.5.29, drizzle-orm 0.45.4, zod 4.6.7, postcss 8.5.34; production dependencies: 0 advisories. |
| C-3 | PASS WITH CONDITIONS / Medium | **Unchanged, decision recorded** | RLS evaluated and deferred; the required changes are documented (SECURITY-REMEDIATION §1.5). |
| C-4 | NEEDS IMPROVEMENT / Medium | **CLOSED** | Device-aware lockout (a known device is locked only by its own failures); forwarded headers trusted only through `TALYX_TRUSTED_PROXY_HOPS`. |
| C-5 | NEEDS IMPROVEMENT / Low | **CLOSED** | Anonymous resets no longer revoke issued links; 3 per user per hour; atomic single use; completing a link revokes all others. |
| C-6 | NEEDS IMPROVEMENT / Low | **PARTIALLY CLOSED** | HSTS in production. CSP `'unsafe-inline'` remains (documented). |
| C-7 | NEEDS IMPROVEMENT / Medium | **CLOSED for the application** | `audit_logs` is append-only via a database trigger; sign-in and sign-out are audited; error logs are redacted. Retention policy still undefined; failed AI calls (F-4) out of scope. |
| C-8 | PASS WITH CONDITIONS / Low | **CLOSED** | Idle timeout (default 120 minutes); `purgeExpired()` runs on sign-in and via `npm run db:maintenance`. |

### Files and functions changed

- **Tenancy:** `server/services/shared.ts` (new `assertRefs`, `assertSourceRef`, `invalidReference`); `server/rbac.ts:assertEmployeeAccess` (org membership checked for every role). Reference checks added in `org.ts` (`createDepartment`, `createPosition`, `createEmployee`, `setPositionRequirements`), `config.ts` (`updateDepartment`, `updatePosition`, `updateEmployee`, plus `org_id` in UPDATE predicates), `performance.ts` (`createGoal`, `createKpi`, `giveFeedback`, `createImprovementPlan`), `lna.ts` (`createAnalysis`, `addGap`, `carryInterventionToIdp`), `idp.ts` (`addObjective`, `addAction`), `learning.ts` (`createProgram`, `updateProgram`, `createPath`, `enroll`, `enrollPath`, `evaluate`), `talent-intel.ts` (`createReviewSession`), `talent.ts` (`nominateToPool`).
- **Authentication:** `server/auth/session.ts` (`isLockedOut`, `login`, `logout`, `resolveSession` idle timeout, `issueToken` `revokeExisting` option, `revokeAllTokens`, `recentSelfServiceResets`, `purgeExpired`, `recordAuthEvent`, `rememberDevice`); new `server/net.ts` (`trustedClientIp`, `requestMeta`); new `server/auth/device.ts`; `server/services/users.ts` (`requestPasswordReset`, `completeToken`, `changeMyPassword`); `app/api/auth/login` and `app/api/auth/token` routes (device cookie); new `scripts/maintenance.ts` with npm script `db:maintenance`.
- **Audit and headers:** migration `db/migrations/0005_security_hardening.sql` (`login_attempts.device_hash` and index; `audit_logs_append_only` trigger); `db/schema.ts`; new `security-headers.js` used by `next.config.js`; `server/errors.ts` (`redactForLog`); `server/mail.ts`.
- **Framework upgrade:** async `cookies()`, `params` and `searchParams` in `server/web.ts`, 3 route handlers and 17 pages and handlers under `app/`; zod 4 `z.partialRecord` for `levelDescriptors` in `org.ts` and `config.ts`. No screen layout, copy or styling changed.

### Tests added

| File | Tests | Covers |
|---|---|---|
| `tests/integration/tenancy-writes.test.ts` (new) | 19 | Each of the 13 audited operations: same-organization create or update succeeds; foreign reference refused; row count unchanged; updated record byte-identical after refusal; error body contains no foreign id or name; error identical to the one for a random UUID. Also: polymorphic `sourceRef`, org-wide role vs foreign employee (`createIdp`, `enroll`, `enrollPath`, `createImprovementPlan`, `nominateToPool`), `setPositionRequirements`, `updateProgram`, `addAction`, the HTTP API body, and the read-side directory leak. |
| `tests/integration/auth-hardening.test.ts` (new) | 20 | Trusted-proxy IP (spoofed entries ignored); attacker cannot lock the user's known device; known device locked by its own failures; identical lock for unknown accounts; per-IP limit only with a trusted IP; device id stored hashed; anonymous resets do not revoke admin links and are capped; completion revokes all links; single use; expiry; admin re-issue replaces; idle timeout; purge job; sign-in/out audit without secrets; admin actions audited; UPDATE/DELETE on `audit_logs` refused (SQLSTATE 42501) with history intact; actor set-null still allowed; no audit write route; HSTS production-only; existing headers kept. |
| `tests/unit/i18n-and-router.test.ts` (1 appended) | 1 | Error-log redaction drops SQL parameters. |

No existing test was changed or removed. The 13 tenancy regressions were also run against the pre-fix service code, where all 19 failed, which shows they detect the vulnerability.

### Results

| Check | Baseline (audit) | After remediation |
|---|---|---|
| `tsc --noEmit` | pass | **pass** |
| Unit + integration (vitest) | 121 / 121 | **161 / 161** (13 files) |
| Browser suite (`scripts/e2e.mjs`, production build on scratch DB `talyx_audit`) | 41 / 41 | **41 / 41**, re-run after a fresh reseed: 41 / 41 |
| `next build` | pass (Next 14.2.5) | **pass** (Next 15.5.29) |
| `drizzle-kit generate` drift check | no changes | **no changes** |
| `npm audit --omit=dev` | 1 critical, 5 high | **0 vulnerabilities** |
| `npm audit` (full tree) | 3 critical, 7 high, 9 moderate | **0 critical, 0 high, 4 moderate** (dev-only, one esbuild advisory via drizzle-kit) |
| Original 13-attack probe, re-run unchanged | 13 ACCEPTED; read leak YES | **13 rejected** ("A referenced record does not exist."); read leak **no** |
| HSTS on production server (`curl -I`) | absent | `max-age=63072000; includeSubDomains` |
| Development database `talyx_dev` | not touched | **not touched** (still 5 applied migrations; apply `0005` with `npm run db:migrate`) |

### Dependency upgrades

`next` 14.2.5 → 15.5.29 (React 18.3.1 kept); `drizzle-orm` 0.36.4 → 0.45.4; `drizzle-kit` 0.28.1 → 0.31.11; `zod` 3.23.8 → 4.6.7; `postcss` → 8.5.34 (direct + npm `overrides`, replacing the copy pinned inside Next); `vitest` 2.1 → 5.1.2 with `vite` 7.3.8; `@types/node` 20 → 22 (matches the Node 22 runtime). The lockfile was regenerated. Remaining advisory: GHSA-67mh-4wv8-2f99 (moderate, esbuild dev server) via `drizzle-kit → @esbuild-kit/esm-loader`. Dev-only, no server is started, and npm's only fix is a downgrade. Accepted.

### RLS decision

**Deferred.** The app runs on one shared `postgres-js` pool and one role (the table owner). Reads run outside transactions, and 85 transactions are opened from inside services. Pre-authentication paths and maintenance jobs must cross organizations, and AI requests are long-lived. A session-level setting would leak across pooled connections. A safe design needs a request-scoped transaction with `SET LOCAL app.org_id`, a separate non-owner application role, an admin `BYPASSRLS` role, `FORCE ROW LEVEL SECURITY`, and AI calls made outside the transaction. These are documented in `docs/SECURITY-REMEDIATION.md` §1.5 as required changes.

### Remaining risks

1. No database-level tenant isolation (RLS deferred); the service layer is the only line of defence, now tested for writes.
2. During an active password-guessing attack, a user's *new* devices are locked for up to 15 minutes. Known devices and admin reset links still work.
3. The per-IP limit is inactive until `TALYX_TRUSTED_PROXY_HOPS` is configured for the deployment.
4. CSP still allows `'unsafe-inline'` scripts.
5. The append-only trigger does not stop a table owner or `TRUNCATE`; production must use a non-owner application role without `TRUNCATE`. Audit retention is undefined.
6. Not in this phase's scope and still open: AI safeguards F-1 to F-6, operations items (H: CI, backups, monitoring, health check), email delivery, and business-logic items E-1, E-3 and E-4.

### Updated verdict

**READY FOR STAGING**, and suitable for internet-reachable staging now that the dependency blocker (I-2) and the cross-tenant write blocker (I-1) are closed. Production still requires items 3–5 and 7 of section I (AI safeguards, operations, email and provisioning). For multi-tenant SaaS it should also adopt RLS or composite tenant keys.
