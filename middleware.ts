import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/forgot", "/invite", "/reset", "/api/auth/login", "/api/auth/forgot", "/api/auth/token"];

/**
 * Edge gate: unauthenticated page requests go to /login. This only checks that
 * a session cookie is present; the session itself is validated against the
 * database on every server render and API call.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (req.cookies.get("talyx_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized", message: "Sign in to continue." }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};
