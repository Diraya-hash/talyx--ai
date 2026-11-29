import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { resolveSession, SESSION_COOKIE } from "@/server/auth/session";
import { toErrorBody } from "@/server/errors";
import { runReport, toCsv } from "@/server/services/reports";

export const dynamic = "force-dynamic";

/** CSV export of a report, with the same permissions and scope as the screen. */
export async function GET(_req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const db = getDb();
  const ctx = await resolveSession(db, (await cookies()).get(SESSION_COOKIE)?.value);
  if (!ctx) return new Response("Sign in to continue.", { status: 401 });
  try {
    const report = await runReport(db, ctx, params.key);
    return new Response(toCsv(report), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="talyx-${report.key}-${report.generatedAt.slice(0, 10)}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    const { status, body } = toErrorBody(err);
    return new Response(body.message, { status });
  }
}
