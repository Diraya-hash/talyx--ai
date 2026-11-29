# TALYX AI assistant: provider choice and design

## Recommendation

**Anthropic Claude through the official TypeScript SDK (`@anthropic-ai/sdk`), called only from the
TALYX server, with TALYX hosting the tool loop.**

Why this is the safest fit for the existing architecture:

1. **Data never leaves the permission model.** TALYX already enforces role, reporting-line scope,
   tenant isolation and sensitivity rules in `server/services/*`. The assistant's tools are thin
   wrappers over those same services, executed in-process with the signed-in caller's context.
   The model can only see what the caller could see on screen; it cannot query the database.
2. **No browser exposure.** The model is called from `server/ai/assistant.ts` behind
   `/api/v1/assistant/ask` (session cookie + same-origin check, like every API route). The key is
   read from `ANTHROPIC_API_KEY` on the server and is never sent to the client.
3. **No new infrastructure.** No vector store, no data export, no hosted agent sandbox: retrieval is
   structured queries the platform already runs. A hosted agent service (e.g. Managed Agents) was
   not chosen because its tools would need a network path back into TALYX and a second copy of the
   authorization model.

## Configuration (environment variables, server only)

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | (unset) | Enables the assistant. Unset → the page states it is not configured. |
| `TALYX_AI_MODEL` | `claude-opus-5-5` | Model id. |
| `TALYX_AI_EFFORT` | `medium` | `low` / `medium` / `high` / `xhigh` / `max`. |
| `TALYX_AI_MAX_TOOL_ROUNDS` | `8` | Tool-call rounds per question (2–12). |
| `TALYX_AI_HOURLY_LIMIT` | `30` | Questions per user per hour (cost control). |

Requests use server-side refusal fallbacks (`fallbacks: "default"`), so a safety-classifier
decline on one model is retried on a suitable fallback model by the API.

## How an answer is produced

```
question ─► Claude (role-filtered tool list, structured-output schema)
             │ tool_use
             ▼
          TALYX tool ─► scoped service (caller's ctx) ─► records
             │ result rows, each with a source id S1, S2…
             ▼
          Claude ─► JSON: summary · data[] · inferences[] · recommendations[] · limitations[]
             ▼
          TALYX verification ─► answer + source list (each source links to its screen)
```

Enforced in code (not only in the prompt):

- **Role-aware tools.** Tools are offered only to roles holding their permission (employees get no
  talent or succession tools); calls to an unoffered tool fail. Each tool then runs through the
  permission-checked services, which also scope rows to the reporting line.
- **Data / inference / recommendation separation** via a JSON schema (structured output).
- **Source references.** Every tool row is registered as a source (`S1…`) with a link to the TALYX
  screen. Data statements citing no registered source are **removed** before the answer is shown,
  and the removal is disclosed. Fabricated ids are dropped from inferences and recommendations.
- **Human review.** Any recommendation based on succession, talent-pool or performance-review
  records is marked *Needs human review*, whatever the model said. The assistant has no write
  tools; every decision still goes through the normal approval workflows.
- **Prompt-injection posture.** Free text in records (feedback, justifications) reaches the model
  only as tool-result data; the system prompt says to treat it as data, and the assistant has no
  tool that could act on an injected instruction.
- **Audit.** Each question is recorded in the audit trail (`ai.ask`) with the tools used, the number
  of sources and any removals.

## Tools

| Tool | Permission | Backed by |
|---|---|---|
| `critical_positions_succession` | succession.view | `successionOverview` |
| `department_competency_gaps` | org.view (scoped) | `positionFit` over visible employees |
| `high_performers_with_development_needs` | review.view_team | `latestFinalizedReview` + `positionFit` |
| `overdue_development_actions` | idp.manage (scoped) | IDP actions + `overdue` rule |
| `talent_pool_succession_risk` | succession.view | `poolPipeline` |
| `unaddressed_lna_recommendations` | lna.manage (scoped) | LNA gaps, causes, interventions |
| `find_employee`, `employee_insights` | org.view / insights.view | `listEmployees`, `employeeRecommendations` |
| `run_report` | the report's own permission | `runReport` (any report in the caller's catalogue) |

## Testing

`tests/integration/assistant.test.ts` drives the real loop with a scripted model (no network, no
cost): request shape, role-filtered tools, scoped tool output, citation verification, forced human
review, refusal, invalid output, not-configured and rate-limit paths. Answer quality against a live
model has **not** been evaluated: that needs an API key and an evaluation set of representative
questions with expected facts, which is the recommended next step before production use.
