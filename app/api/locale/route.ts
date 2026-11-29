import { NextResponse } from "next/server";
import { z } from "zod";
import { LOCALE_COOKIE } from "@/server/web";
import { sameOrigin } from "@/server/api/router";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const parsed = z.object({ locale: z.enum(["en", "ar"]) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "validation_failed" }, { status: 422 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(LOCALE_COOKIE, parsed.data.locale, { sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}
