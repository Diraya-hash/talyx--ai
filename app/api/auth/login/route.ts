import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { login, SESSION_COOKIE } from "@/server/auth/session";
import { sameOrigin } from "@/server/api/router";
import { AppError } from "@/server/errors";
import { requestMeta } from "@/server/net";
import { setDeviceCookie, withDeviceId } from "@/server/auth/device";

const input = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden", message: "Cross-origin request." }, { status: 403 });
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "validation_failed", message: "Enter an email and password." }, { status: 422 });
  }
  try {
    const meta = withDeviceId(requestMeta(req));
    const session = await login(getDb(), parsed.data.email, parsed.data.password, meta);
    if (!session) {
      return NextResponse.json({ error: "invalid_credentials", message: "Email or password is incorrect." }, { status: 401 });
    }
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: session.expiresAt,
    });
    setDeviceCookie(res, meta.deviceId);
    return res;
  } catch (err) {
    if (err instanceof AppError && err.status === 429) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 429 });
    }
    throw err;
  }
}
