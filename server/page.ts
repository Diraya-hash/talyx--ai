import "server-only";
import { getDb } from "@/db/client";
import { getDictionary } from "@/lib/i18n";
import { can, type Permission } from "./rbac";
import { requireCtx } from "./web";
import { AppError } from "./errors";

/** Everything a server page needs: caller, dictionary, locale and database. */
export async function pageContext() {
  const ctx = await requireCtx();
  return { ctx, db: getDb(), t: getDictionary(ctx.locale), locale: ctx.locale };
}

export { can };
export type { Permission };

/** Run a read; turn 403/404 into null so a page can render a restricted state instead of crashing. */
export async function tryRead<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError && (err.status === 403 || err.status === 404)) return null;
    throw err;
  }
}
