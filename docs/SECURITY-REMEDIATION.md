# TALYX Security Remediation (Phase 2.6)

| | |
|---|---|
| Date | 2026-11-29 |
| Branch | `claude/talyx-enterprise-foundation` (not merged into `main`) |
| Scope | Findings C-1 to C-8 of `docs/PRODUCTION-READINESS-AUDIT.md` |
| Constraints kept | No screens redesigned, no features removed, brand unchanged; the development database was not reset or modified; tests that write data ran on scratch databases (`talyx_test`, `talyx_audit`); no Anthropic API calls. |

This document describes what changed in the architecture and why. The evidence (test counts, scan results, probe output) is in the dated remediation section of the audit report.

---

## 1. Tenant isolation strategy

### 1.1 The rule

Every id that arrives from a client is untrusted. A service may only store or follow it after it has checked that the id belongs to **the caller's organization, taken from the session** (`ctx.orgId`). The client never supplies an organization id: input schemas have no `orgId` field, Zod strips unknown keys, and every insert sets `orgId: ctx.orgId` after spreading the input.

### 1.2 Mechanism

`server/services/shared.ts` adds:

| Function | Purpose |
|---|---|
| `assertRefs(db, ctx, { department, position, employee, competency, cycle, learningPath, learningProgram, kpi, goal, idp, lnaGap, performanceReview, competencyAssessment, talentAssessment, successorNomination, developmentAction })` | One query per kind: `SELECT id FROM <table> WHERE org_id = ctx.orgId AND id IN (...)`. Null and omitted values are skipped (an optional reference may be left empty); arrays are de-duplicated; any missing id fails the whole call. |
| `assertSourceRef(db, ctx, "idp" \| "enrollment", source, sourceRef)` | Validates polymorphic `source_ref` columns. Each source kind maps to its backing table (e.g. `lna` → `lna_gaps`, `performance` → `performance_reviews`, `succession` → `successor_nominations`, `competency_gap`/`skill_gap` → `competency_assessments`). A source kind with no backing record (`manual`, `career_aspiration`, `manager`, `self`) accepts no reference at all. |
| `invalidReference()` | The single error: `422 invalid_reference`, "A referenced record does not exist." |

The error is the same for an id that belongs to another organization and for one that does not exist, and the message contains no id, name or table. There is therefore no existence oracle. The regression suite checks this by comparing, for every case, the error for the foreign id with the error for a random UUID.

### 1.3 Employee scoping

`server/rbac.ts:assertEmployeeAccess` previously returned early for organization-wide roles (admin, HRBP) without checking that the employee was in the caller's organization. It now checks membership first, for every role, and answers `404 Employee not found` for foreign and non-existent employees alike. This closed further paths beyond the 13 audited ones: `createIdp`, `enroll`, `enrollPath`, `createImprovementPlan`, `nominateToPool` and `submitTalentAssessment`.

### 1.4 Write sites now validated

| Domain | Function | References validated |
|---|---|---|
| Organization | `org.createDepartment` | `parentId` |
| | `org.createPosition` | `departmentId`, `reportsToPositionId` |
| | `org.createEmployee` | `departmentId`, `positionId`, `managerId` |
| | `org.setPositionRequirements` | every `competencyId` |
| Configuration | `config.updateDepartment` | `parentId` (plus `org_id` in the UPDATE predicate) |
| | `config.updatePosition` | `departmentId`, `reportsToPositionId` (plus `org_id` predicate) |
| | `config.updateEmployee` | `departmentId`, `positionId`, `managerId` (plus `org_id` predicate) |
| Performance | `performance.createGoal` (department level) | `departmentId` |
| | `performance.createKpi` | `ownerEmployeeId` |
| | `performance.giveFeedback` | `competencyId` |
| | `performance.createImprovementPlan` | `employeeId` (via `assertEmployeeAccess`), `reviewId` (must be this employee's review) |
| LNA | `lna.createAnalysis` | `departmentId`, `cycleId` |
| | `lna.addGap` | `competencyId` |
| | `lna.carryInterventionToIdp` | `ownerEmployeeId` |
| IDP | `idp.createIdp` | `employeeId` (via `assertEmployeeAccess`) |
| | `idp.addObjective` | `competencyId`, polymorphic `sourceRef` |
| | `idp.addAction` | `ownerEmployeeId`, `learningProgramId` |
| Learning | `learning.createProgram` / `updateProgram` | `competencyId` (plus `org_id` predicate on update) |
| | `learning.createPath` | `competencyId`, `targetPositionId` (programs were already checked) |
| | `learning.enroll` | `employeeId`, `pathId`, polymorphic `sourceRef` |
| | `learning.enrollPath` | `employeeId` (checked before any read) |
| | `learning.evaluate` | `kpiId` |
| Talent | `talent-intel.createReviewSession` | `departmentId`, `cycleId` |
| | `talent.nominateToPool` | `employeeId`; the assessment lookup is now org-filtered |

Every other id-accepting write was inspected and was already org-checked (succession plans and nominations, career paths, moves, competency assessments, rating scales, cycles, users and memberships).

### 1.5 Row-Level Security decision: deferred, with required changes documented

The current architecture was checked before deciding:

| Aspect | Current state | Consequence for RLS |
|---|---|---|
| Connections | One process-wide `postgres-js` pool (`db/client.ts`, `max` 10, `prepare: false`), one database role. | A session-level `SET app.org_id` would leak to the next request that borrows the connection. Only `SET LOCAL` inside a transaction is safe. |
| Transactions | Reads run outside transactions. 85 `db.transaction(...)` blocks are opened from inside services. | Every request would need one outer transaction carrying `SET LOCAL`, with services running nested savepoints inside it. Every service would have to be threaded with that transaction. |
| Org context | Resolved per request from the session (`resolveSession`, `server/web.ts:getCtx`). | Available, but only after the session lookup. |
| Pre-authentication paths | Login, token lookup, password reset and session resolution must read `users`, `sessions` and `user_tokens` before any organization is known. | These tables need a separate policy or a separate privileged path. |
| Background and admin work | Migrations, seed, test truncation and the new maintenance job act across organizations. | They need a role with `BYPASSRLS`, kept apart from the application role. |
| Ownership | The application connects as the table owner. | Owners bypass RLS unless `FORCE ROW LEVEL SECURITY` is set. |
| Long requests | AI assistant requests hold a request open across model calls. | A request-wide transaction would hold a pooled connection, and possibly locks, for the duration of an LLM call. |

**Decision:** RLS is not enabled in this phase. Enabling it safely needs a request-scoped transaction model, a role split and changes to the AI request lifecycle. That is an architectural change, and it carries a real risk of connection exhaustion and of silently empty reads if any path misses the setting. Isolation remains enforced in the service layer, which is now validated on writes as well as reads and covered by tests.

**Required changes to adopt RLS later:**
1. Two database roles: `talyx_app` (no `BYPASSRLS`, not the table owner, no `TRUNCATE`), and `talyx_admin` (owner, `BYPASSRLS`) for migrations, seed and maintenance.
2. A request wrapper `withOrg(ctx, fn)` that opens one transaction, runs `SELECT set_config('app.org_id', ctx.orgId, true)`, and passes the transaction handle to services. Services already accept an `Executor`, so this is mechanical.
3. Policies `USING (org_id = current_setting('app.org_id')::uuid)` with matching `WITH CHECK` on every tenant table, plus `FORCE ROW LEVEL SECURITY`.
4. Narrow `SECURITY DEFINER` functions, or the admin role, for the pre-authentication lookups.
5. AI assistant: release the transaction before the model call and re-open one per tool call.
6. A test asserting that a query without `app.org_id` returns no rows.

Composite foreign keys `(org_id, id)` would be a lighter database-level alternative for reference integrity. They need a unique `(org_id, id)` on each parent table and a migration that rewrites every FK; this is also listed as future work.

---

## 2. Dependency upgrades

| Package | Before | After | Why |
|---|---|---|---|
| `next` | 14.2.5 | **15.5.29** | Critical and high advisories (authorization bypass, cache poisoning, image-optimizer and Server Actions DoS, SSRF). The 14.x line has unpatched critical advisories. 15.5.29 is the patched release that still supports React 18, so React was not upgraded. |
| `drizzle-orm` | 0.36.4 | **0.45.4** | SQL injection via identifier escaping (fixed ≥ 0.45.2). |
| `drizzle-kit` | 0.28.x | **0.31.11** | Pairs with drizzle-orm 0.45. |
| `zod` | 3.23.8 | **4.6.7** | High: memory exhaustion on oversized constrained collections (fixed only in 4.6.6+). |
| `postcss` | 8.4.x, plus 8.4.31 pinned inside Next | **8.5.34** (direct + `overrides`) | High: XSS in stringify and source-map path traversal. Next pins an old postcss, so an npm `overrides` entry forces the patched one. |
| `vitest` / `vite` | 2.1.x / 5.x | **5.1.2 / 7.3.8** | Critical (dev only): `tinypool` prototype pollution to RCE. |
| `@types/node` | 20 | **22** | Matches the Node 22 runtime; required by vitest 5. |

Code changes these required:
- **Next 15 async request APIs.** `cookies()` is awaited in `server/web.ts`, `app/api/auth/logout`, `app/api/reports/[key]` and `app/api/v1/[...path]`. `getLocale()` is now async. Page and route `params` and `searchParams` are typed as `Promise` and awaited in 17 pages and handlers. No rendering changes.
- **Zod 4.** `z.record(z.enum([...]))` became exhaustive in v4. The two competency `levelDescriptors` schemas use `z.partialRecord`, which keeps the v3 behavior of accepting partial descriptor maps. No other schema change was needed; `ZodError.flatten()` still produces the same error body.

Remaining advisories after upgrade: production dependencies have **0**. Development dependencies have 4 moderate findings, one advisory (GHSA-67mh-4wv8-2f99, the esbuild development server answering cross-origin requests). It is reached only through `drizzle-kit → @esbuild-kit/esm-loader`. drizzle-kit uses esbuild to load the schema file and never starts an esbuild server. It is not shipped in the production bundle, and npm's only "fix" is a downgrade to drizzle-kit 0.18. Accepted; revisit when drizzle-kit drops `@esbuild-kit`.

---

## 3. Authentication improvements

### 3.1 Lockout that cannot be used to lock users out (C-4)

The old policy locked an email for everyone after 5 failures, so anyone could keep a known user (for example an HR administrator) locked out.

New policy (`server/auth/session.ts:isLockedOut`, `LOCKOUT`):
- **Device cookie.** `talyx_device` is a random 32-byte, httpOnly, SameSite=Lax cookie (Secure in production) with a one-year lifetime. It is set after a successful sign-in, invitation or reset. Only its SHA-256 hash is stored, in the new `login_attempts.device_hash` column.
- **Known device.** A device that signed in successfully as this email within 90 days is locked only by its **own** failures (5 in 15 minutes). An attacker guessing from elsewhere cannot affect it.
- **Unrecognized devices** share a per-email budget (5 failures in 15 minutes) and a per-IP budget (30). The IP budget applies only when the IP is trusted (3.2) and never counts failures from known devices.
- **Recovery path.** Completing an administrator-issued reset link signs the user in directly and registers the device, even while unrecognized devices are locked.
- The lock is checked before the password, and the answer is the same for existing and non-existent accounts.

### 3.2 Trusted proxy client IP

`server/net.ts:trustedClientIp`: `X-Forwarded-For` and `X-Real-IP` are **ignored by default**. Setting `TALYX_TRUSTED_PROXY_HOPS=N` (the number of reverse proxies in front of the app) takes the N-th entry from the **right**, which is the address the outermost trusted proxy observed. Client-supplied entries to its left are never used. Values that are not valid IP addresses are rejected. With no trusted IP, the per-IP limit is simply not applied; it is never computed from forged data.

### 3.3 Reset links (C-5)

- Anonymous "forgot password" requests no longer revoke earlier links (`issueToken(..., { revokeExisting: false })`), so nobody can cancel a link an administrator sent just by knowing the email address.
- Anonymous requests are capped at 3 per user per hour (`RESET_REQUESTS_PER_HOUR`). Further requests are silently dropped, and the endpoint's response is unchanged (no enumeration).
- An administrator re-issuing a link still replaces the previous one (deliberate intent).
- Single use is now atomic: completion claims the token with `UPDATE ... WHERE used_at IS NULL RETURNING`, so a concurrent second use fails.
- When any invite or reset link is completed, and on any password change, **all** of the user's outstanding tokens are revoked.
- Expiry is unchanged (invite 7 days, reset 1 hour).

### 3.4 Sessions (C-8)

- **Idle timeout.** `TALYX_SESSION_IDLE_MINUTES`, default 120. A session idle longer than this is deleted on its next use. The 12-hour absolute lifetime is unchanged.
- **Cleanup.** `purgeExpired()` deletes expired or idle sessions, failed login attempts older than 30 days, all attempts older than 90 days (the known-device window), and spent or expired tokens older than 30 days. It runs opportunistically on sign-in (at most every 10 minutes per process; failures are swallowed) and as `npm run db:maintenance` for a scheduler. **Operators should schedule it**, for example every 15 minutes.

---

## 4. Audit integrity controls (C-6, C-7)

- **Append-only at the database.** Migration `0005_security_hardening.sql` installs trigger `audit_logs_append_only`. `DELETE` is refused, cascades included. `UPDATE` is refused except the single change PostgreSQL makes when an actor's user row is deleted (`actor_user_id → NULL` via `ON DELETE SET NULL`), and every other column must be unchanged for that. Errors use SQLSTATE `42501`. No existing audit row was altered by the migration.
- **No API path.** The only audit route is `GET /api/v1/audit`; the tests assert that POST, PATCH and DELETE return 404.
- **Authentication events.** `auth.sign_in` (with method and session id) and `auth.sign_out` (session id) are written to `audit_logs`. Tokens, token hashes, passwords and device identifiers are never recorded. Failed attempts stay in `login_attempts` (they may concern accounts that do not exist and have no organization).
- **Administrative actions** (invite, resend, role/link change, activate/deactivate, reset-link issue, session revocation, organization settings) were already audited; tests now assert it.
- **No sensitive data in logs.** Unexpected errors are logged through `redactForLog()`, which drops the SQL text and bound parameters that ORM errors carry (they can contain password or token hashes and personal data). In production the mail stub no longer logs recipients or bodies. The development-only console mailer still prints reset links, by design.
- **HSTS.** `Strict-Transport-Security: max-age=63072000; includeSubDomains` is sent in production builds (`security-headers.js`). Browsers ignore it over plain HTTP, so local production builds are unaffected. `TALYX_DISABLE_HSTS=1` exists only for an HTTP-only staging host.

---

## 5. New configuration

| Variable | Default | Meaning |
|---|---|---|
| `TALYX_TRUSTED_PROXY_HOPS` | `0` | Reverse proxies in front of the app. `0` ignores forwarded headers. |
| `TALYX_SESSION_IDLE_MINUTES` | `120` | Idle timeout. |
| `TALYX_DISABLE_HSTS` | unset | `1` suppresses HSTS (HTTP-only staging only). |

Deployment steps: run `npm run db:migrate` (applies `0005`) and schedule `npm run db:maintenance`. Do not grant `TRUNCATE` (or table ownership) on `audit_logs` to the application role in production.

---

## 6. Remaining limitations

1. **No RLS.** Tenant isolation is enforced in the application layer only (see 1.5).
2. **New-device sign-in during an active attack.** While someone is guessing a user's password, that user cannot sign in from a **new** device for up to 15 minutes. Known devices and administrator-issued reset links still work. A CAPTCHA or progressive delay would remove this; neither was added, to avoid a third-party dependency.
3. **The per-IP limit needs configuration.** Without `TALYX_TRUSTED_PROXY_HOPS`, distributed guessing is bounded only per email.
4. **CSP still allows `'unsafe-inline'` scripts** (needed by Next's inline bootstrap). A nonce-based CSP needs middleware-generated nonces; not done.
5. **The append-only trigger can be disabled by the table owner, and `TRUNCATE` bypasses it.** It protects against the application and SQL injection running as a non-owner role, not against a DBA. Ship audit rows to external immutable storage if that is a requirement. Deleting an organization that has audit history is now refused until a DBA intervenes (no application feature deletes organizations).
6. **Audit retention is not defined.** Rows are kept indefinitely.
7. **Out of scope for this phase** (unchanged from the audit): AI safeguards F-1 to F-6, operations (CI, backups, monitoring), email delivery, and the business-logic items E-1, E-3 and E-4.
