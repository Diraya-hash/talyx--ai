import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { sameOrigin } from "@/server/api/router";
import { SESSION_COOKIE } from "@/server/auth/session";
import { toErrorBody } from "@/server/errors";
import { requestMeta } from "@/server/mail";
import { completeToken } from "@/server/services/users";

/** Accept an invitation or complete a password reset, then sign in. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  try {
    const session = await completeToken(getDb(), await req.json().catch(() => null), requestMeta(req));
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: session.expiresAt,
    });
    return res;
  } catch (err) {
    const { status, body } = toErrorBody(err);
    return NextResponse.json(body, { status });
  }
}
