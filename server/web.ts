// Next.js bindings: request-scoped caller context for server components and
// route handlers. Business logic never imports this file.

import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { resolveSession, SESSION_COOKIE } from "./auth/session";
import type { Ctx } from "./context";

export const LOCALE_COOKIE = "talyx-locale";

/** The signed-in caller for this request, or null. Cached per request. */
export const getCtx = cache(async (): Promise<Ctx | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const ctx = await resolveSession(getDb(), token);
  if (!ctx) return null;
  const locale = jar.get(LOCALE_COOKIE)?.value;
  return { ...ctx, locale: locale === "ar" ? "ar" : locale === "en" ? "en" : ctx.locale };
});

/** For pages: the caller, or a redirect to the sign-in page. */
export async function requireCtx(): Promise<Ctx> {
  const ctx = await getCtx();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function getLocale(): Promise<"en" | "ar"> {
  return (await cookies()).get(LOCALE_COOKIE)?.value === "ar" ? "ar" : "en";
}
