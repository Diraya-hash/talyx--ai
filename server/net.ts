// Client network identity for rate limiting and session records.
//
// Forwarded headers are client-controlled unless a proxy we trust rewrote
// them, so they are IGNORED by default. Set TALYX_TRUSTED_PROXY_HOPS to the
// number of reverse proxies in front of the app (e.g. 1 for a single load
// balancer that appends to X-Forwarded-For). The client address is then the
// entry that many hops from the RIGHT of X-Forwarded-For: everything to the
// left of it was supplied by the client and can be forged.

import { isIP } from "node:net";
import { DEVICE_COOKIE, type LoginMeta } from "./auth/session";

export function trustedProxyHops(): number {
  const n = Number(process.env.TALYX_TRUSTED_PROXY_HOPS ?? 0);
  return Number.isInteger(n) && n > 0 && n < 10 ? n : 0;
}

/** The client IP as established by trusted proxies, or null when it cannot be trusted. */
export function trustedClientIp(headers: Headers, hops = trustedProxyHops()): string | null {
  if (hops === 0) return null;
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (chain.length < hops) return null;
  const candidate = chain[chain.length - hops];
  return isIP(candidate) ? candidate : null;
}

export function readCookie(headers: Headers, name: string): string | null {
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** IP (trusted only), user agent and device cookie for a request. */
export function requestMeta(req: Request): LoginMeta {
  return {
    ip: trustedClientIp(req.headers),
    userAgent: req.headers.get("user-agent"),
    deviceId: readCookie(req.headers, DEVICE_COOKIE),
  };
}
