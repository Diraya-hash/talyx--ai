import type { Executor } from "@/db/client";
import { auditLogs } from "@/db/schema";
import type { Ctx } from "./context";

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
};

/** Record a state change. Call inside the same transaction as the change. */
export async function audit(db: Executor, ctx: Ctx, e: AuditEntry): Promise<void> {
  await db.insert(auditLogs).values({
    orgId: ctx.orgId,
    actorUserId: ctx.userId,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    before: (e.before ?? null) as never,
    after: (e.after ?? null) as never,
    reason: e.reason ?? null,
  });
}
