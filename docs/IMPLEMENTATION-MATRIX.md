# TALYX implementation matrix

Status as of the `claude/talyx-enterprise-foundation` branch. "Functional" means backed by
the database, enforced by server-side permissions, covered by tests, and usable in the UI.

## Phase 0: audit of the starting point (v0.2.0)

| Area | Found | Assessment |
|---|---|---|
| Frontend | Next.js 14, 10 pages (dashboard, assistant, talent, talent review, succession, learning, LNA, development, reports) | Visually complete; every figure came from `lib/mock-data.ts` |
| Backend / database | None | No persistence; actions (status cycling, LNA results) were lost on refresh |
| Authentication | None | — |
| Permissions | Client-side role switcher stored in `localStorage` | Not a security boundary: any visitor could select Administrator |
| Business logic | `lib/lna.ts` mapped every gap to a course; 9-box positions hard-coded | Contradicted "do not prescribe training for every gap" |
| Bilingual | English only (`lang="en"`, physical left/right CSS) | No Arabic, no RTL |
| Themes | Light (Draya) / dark / system via `next-themes` | Working: preserved |
| Tests | None | — |
| Performance management | Not present | Entire domain missing |

## Current status by domain

### Foundation

| Capability | Status | Where |
|---|---|---|
| Organizations, departments, positions, employees (shared records) | Functional | `db/schema.ts`, `server/services/org.ts` |
| Competency framework: competencies and skills, configurable categories (each mapped to a rule type), proficiency level labels | Functional, admin UI | `/admin?tab=competencies`, `server/services/config.ts` |
| Positions (create, edit, deactivate, reporting line) and competency requirements | Functional, admin UI | `/admin?tab=positions` |
| Competency assessments (self / manager / assessment centre / review), history | Functional | Employee profile |
| Authentication (sessions, scrypt) | Functional | `server/auth/*`, `/login` |
| RBAC + reporting-line scope + separation of duties | Functional, tested | `server/rbac.ts`, `tests/integration/*` |
| Audit trail | Functional (all service writes) | `server/audit.ts`, `/audit` |
| Multi-tenant isolation (`org_id` scoping) | Functional, tested | `tests/integration/admin.test.ts` | Configuration changes alter behaviour (category types, rating scales, requirements, reporting lines, termination); invitation, reset, deactivation, role change, last-admin guard, password change, lockout |
| `tests/integration/learning.test.ts` | IDP completion sync, effectiveness, duplicate/capacity/scope rules, evaluation permissions, recommendations with barrier causes, scoped analytics, LNA → programs |
| `tests/integration/talent-intel.test.ts` | Evidence requirement, review-session workflow and movement, history, segmentation, critical talent, career paths, atomic moves with succession hit, pool pipeline risk |
| `tests/integration/reports.test.ts` | All reports run for HR; manager catalogue and scope; figures match records; demo/live labelling; CSV format with bilingual names |
| `tests/integration/assistant.test.ts` | Assistant loop with a scripted model: request shape, role-filtered tools, scoped tool output, citation verification, forced human review, refusal/invalid/not-configured/rate-limit |
| `tests/integration/security.test.ts` |
| Arabic / English with RTL | Functional for the shell and every new screen | `lib/i18n/*` |
| Organization settings, departments (hierarchy), employee assignments and status | Functional, admin UI; circular reporting lines rejected; termination deactivates the account | `/admin?tab=organization`, `?tab=structure` |
| Performance rating scales (3–10 labelled points, bilingual) and cycle configuration | Functional, admin UI; the scale bounds ratings and labels the review form; locked once a cycle is live | `/admin?tab=performance` |
| User administration: invite, role assignment, employee link, deactivate/reactivate, sign-out-everywhere; last-admin protection | Functional, admin UI | `/admin?tab=users`, `server/services/users.ts` |
| Invitations and password reset (single-use hashed tokens, 7 days / 1 hour) | Functional; **links are shown to the admin, no email is sent** (no mail provider configured) | `/invite/[token]`, `/reset/[token]`, `/forgot` |
| Account self-service: profile, language, password change (signs out other devices), session list and revocation | Functional | `/account` |
| Login rate limiting (5 failures per email or 30 per IP in 15 minutes) | Functional, tested | `server/auth/session.ts` |
| Single sign-on | **Investigated, not built**: OIDC against the customer IdP recommended | `docs/SSO.md` |

### A. Performance management

| Capability | Status |
|---|---|
| Review cycles with configurable scale and goal/competency weighting; stage workflow | Functional |
| Organization → department → individual goal cascade with alignment rules | Functional |
| Goal weights validation (review shows a warning when weights do not total 100%) | Functional |
| KPIs: target, baseline, unit, direction, owner, frequency; periodic actuals; achievement | Functional |
| Self-assessment, then manager assessment (enforced order and roles) | Functional |
| Competency-based assessment, feeding the shared competency record | Functional |
| Manager ratings hidden from the employee until finalization | Functional |
| Calibration with mandatory reason, adjustment history and audit | Functional |
| Finalization; cycle cannot close with open reviews | Functional |
| Continuous feedback (recognition / constructive / request; manager-only visibility) | Functional |
| Performance improvement plans (objectives, success criteria, support, closure) | Functional (create via API; view and close in UI) |
| Analytics: completion, mean, distribution, calibration movement | Functional |

### B. Learning needs analysis

| Capability | Status |
|---|---|
| Organizational, departmental and individual analyses with approval workflow | Functional |
| Gap derivation from position requirements, latest assessments, finalized reviews, KPI shortfalls | Functional |
| Strategic and future capability gaps (analyst-entered, with documented basis) | Functional |
| Priority scoring (severity × impact × urgency × reach) | Functional; impact and urgency must be confirmed by the analyst (start at 3) |
| Root-cause analysis: knowledge, skill, behavioural, process, technology, organizational, resource | Functional |
| Interventions locked until a cause is documented, and they must address a documented cause | Functional, tested (training is refused for process-only causes) |
| Eight intervention types, including non-training | Functional |
| Approved individual interventions carried into the IDP | Functional |
| Consolidated organizational priorities from approved analyses | Functional |
| Learning program catalogue | Seeded; no catalogue management UI |

### C. Talent management

| Capability | Status |
|---|---|
| Configurable 9-box framework: potential criteria and weights, performance and potential thresholds, versioned | Functional, admin UI (`/admin?tab=talent`) |
| Talent assessment: performance from the finalized review, potential from rated criteria | Functional |
| Assessments need HR approval by someone other than the assessor | Functional, tested |
| 9-box from approved assessments only; pending queue | Functional |
| Talent pools with eligible boxes; nomination needs an approved assessment and a justification; HR decides | Functional |
| Assessment history per employee | Functional |
| Critical talent (flight risk, impact of loss) | Captured on assessments; feeds succession risk |
| Career paths (position → position, typical years) and career options with readiness against the next role | Functional (`/talent?tab=mobility`, employee profile) |
| Talent review sessions: planned → in progress → closed; assessments decided inside a session; cannot close with open assessments | Functional, tested |
| Potential assessment evidence: written evidence required for every criterion | Functional, tested |
| Assessment history with box movement (new / up / down / same) | Functional |
| Talent pool management: edit eligibility, deactivate, remove members (with reason) | Functional |
| Talent segmentation (top talent, high potential, high performer, core, at risk) overall and by department; 9-box distribution | Functional |
| Critical talent: high impact of loss, retention risk, ready-now cover for their role, pools, development plan | Functional |
| Internal mobility: moves recorded atomically with position change; succession "hit" when an approved successor fills the role; mobility analytics | Functional, tested |
| Pipeline analytics: talent-pool succession risk score (transparent formula) and critical-position readiness buckets | Functional |

### D. Succession planning

| Capability | Status |
|---|---|
| Position criticality assessment (weighted, history kept) | Functional |
| Configurable readiness scale (default: ready now, 1–2 years, 3–5 years, not yet ready) | Functional, admin UI (`/admin?tab=succession`) |
| Many successors per position; many positions per employee | Functional, tested |
| Nomination with evidence; approval by someone other than the nominator | Functional |
| Readiness re-assessment with evidence and history | Functional |
| Successor development gaps against the target position | Functional (feeds IDP proposals and recommendations) |
| Coverage, vacancy-risk classification with reasons, emergency successors | Functional |
| Succession analytics (coverage rate, at-risk roles, pending decisions) | Functional |

### E. Individual development plans

| Capability | Status |
|---|---|
| Plans with objectives sourced from performance, competency/skill gaps, aspiration, talent, succession, LNA | Functional |
| Objective proposals generated from current-position and succession gaps | Functional |
| Actions with objective, description, method, owner, start, due, status, success criteria, completion evidence | Functional; evidence is required to complete |
| 70-20-10 classification and balance guidance | Functional |
| Learning program link, milestones, progress, overdue tracking | Functional |
| Submit → approve (manager or HR, never the subject) → evaluate effectiveness and close | Functional |
| Manager feedback; return with comments | Functional |

### Learning and development (Phase 2, increment 2)

| Capability | Status |
|---|---|
| Program catalogue: courses, workshops, e-learning, certifications, multi-activity development programs; target competency and level; capacity | Functional (`/learning?tab=catalog`) |
| Learning activities (sessions, modules, assignments, assessments, coaching, projects; required vs optional) | Functional |
| Learning paths (ordered programs toward a competency or target position); path enrollment | Functional |
| Enrollment by self, manager (reporting line) or HR, with source: LNA, IDP, succession, performance review, manager, self | Functional; duplicates and over-capacity refused |
| Completion tracking: activity checklist; completion when all required activities are done; manual confirmation by manager/HR only | Functional |
| IDP link: enrolling from a formal-learning action; completion completes the action with evidence | Functional, tested |
| Training evaluation, 4 levels: reaction (learner), learning pre/post (HR), behaviour (manager, records a competency re-assessment), results (HR) | Functional, permission-tested |
| Effectiveness per program: completion rate, reaction, learning gain, behaviour, competency uplift, each with sample size | Functional (`?tab=effectiveness`) |
| Learning analytics: participation by department, completion rate, hours, enrollments by source (scoped by role) | Functional |
| Learning recommendations from current-position and succession gaps; "not indicated" when the documented root cause is a barrier | Functional (employee profile) |
| Organizational LNA priorities show matching catalogue programs | Functional |
| External LMS / content delivery | **Not in scope**: TALYX records learning; it does not host content |

### Intelligence layer

| Capability | Status |
|---|---|
| Rule engine over the shared record (`domain/intelligence.ts`): 8 recommendation types | Functional, unit-tested |
| Every recommendation lists its evidence (record ids + statement) | Functional |
| Sensitive outcomes flagged "needs human approval"; the engine never writes | Functional |
| Talent and succession signals hidden from the subject's own view | Functional, tested |
| Live dashboard metrics from scoped records | Functional |
| LLM assistant (Claude via `@anthropic-ai/sdk`, server-side): role-filtered read-only tools over the scoped services, data / inference / recommendation separation, verified source references, forced human review for talent/succession, audit, hourly limit | Functional when `ANTHROPIC_API_KEY` is set; loop tested with a scripted model. **Answer quality against a live model not yet evaluated** (needs a key and an eval set). See `docs/AI.md` |

### Reports and analytics (Phase 2, increment 4)

24 database-driven reports in `/reports`, each computed through the same scoped services as
the screens (managers see their reporting line; HR-only data stays HR-only), each
downloadable as CSV (`/api/reports/<key>`), bilingual.

| Domain | Reports |
|---|---|
| Performance | Performance distribution, goal achievement, KPI performance, review completion, performance trends |
| LNA | Organizational capability gaps, departmental needs, root-cause distribution, intervention recommendations (incl. unaddressed), priority development needs |
| Talent | Talent distribution, 9-box distribution, talent pool composition, high-potential assessment (with evidence count), talent movement |
| Succession | Critical position coverage, successor readiness, vacancy risk, positions without successors, succession pipeline |
| Development | IDP completion, development actions (70-20-10), learning participation, development effectiveness |

**Real vs demonstration data.** Organizations carry an `is_demo` flag (set by the seed). Every
report, its CSV header and the dashboard show "Demonstration data" for a demo tenant and
"Live data from TALYX records" otherwise. The dashboard's former illustrative charts were
removed and replaced by report snapshots.

### Pages still showing sample data

None. Every page reads persisted records; the demo tenant is labelled as demonstration data.

## Known gaps and next steps

1. **Email delivery**: invitations and resets work through links an admin copies. Sending them
   needs a mail provider decision (SMTP relay, SES, Microsoft Graph…); `server/mail.ts` is the hook.
2. **SSO**: architecture in `docs/SSO.md`; needs the customers' identity providers and a
   secret-storage decision.
3. **Multi-organization users**: a user belongs to one organization; switching organizations is
   not supported.
4. **Recommendation text inside evidence notes** is generated in English. The UI chrome and
   every system label are bilingual; user-entered text (evidence, rationale) stays in the
   language it was written in.
5. **Row-level security in Postgres** as defence in depth (isolation is enforced in the service
   layer today and covered by tests).
6. **LMS integration** to replace the remaining sample-data pages.
7. **Deployment**: the app now needs a server runtime and a Postgres database (`DATABASE_URL`).
   The previous static-only deployment no longer applies.

## Test coverage

| Suite | Scope |
|---|---|
| `tests/unit/domain.test.ts` | Scoring, KPI achievement, workflow order, calibration, LNA priority and root-cause guardrails, 9-box, pool eligibility, criticality, coverage, vacancy risk, 70-20-10, IDP validation |
| `tests/unit/intelligence.test.ts` | The reference case (strong performer with a leadership gap), approval gating, cause-driven methods, barrier escalation, successor gaps, PIP and overdue rules |
| `tests/unit/i18n-and-router.test.ts` | Arabic/English key and placeholder parity, no `·` in Arabic, RTL-safe classes, API route matching, permission matrix |
| `tests/integration/workflows.test.ts` | Full seeded workflows; permissions, visibility, alignment, KPI, LNA, talent, succession, IDP, intelligence and dashboard against Postgres |
| `tests/integration/admin.test.ts` | Configuration changes alter behaviour (category types, rating scales, requirements, reporting lines, termination); invitation, reset, deactivation, role change, last-admin guard, password change, lockout |
| `tests/integration/security.test.ts` | Tenant isolation, authentication, API boundary (401 / 403 cross-origin / 404 / 422) |
| `scripts/e2e.mjs` | Browser: login, employee → manager review flow, restricted access, recommendations, 9-box, LNA, Arabic RTL, dark mode, no overflow at 390 px |
