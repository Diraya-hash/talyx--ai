// Device cookie helper for the sign-in routes (see DEVICE_COOKIE in session.ts).

import type { NextResponse } from "next/server";
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE_S, newToken, type LoginMeta } from "./session";

/** Use the browser's existing device id, or mint one to be set on success. */
export function withDeviceId(meta: LoginMeta): LoginMeta & { deviceId: string } {
  return { ...meta, deviceId: meta.deviceId && meta.deviceId.length >= 20 ? meta.deviceId : newToken() };
}

export function setDeviceCookie(res: NextResponse, deviceId: string) {
  res.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE_S,
  });
}
