import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { sameOrigin } from "@/server/api/router";
import { requestPasswordReset } from "@/server/services/users";
import { sendMail } from "@/server/mail";

/** Always answers the same way, whether or not the account exists. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const parsed = z.object({ email: z.string().max(200) }).safeParse(await req.json().catch(() => null));
  if (parsed.success) {
    const { deliver } = await requestPasswordReset(getDb(), parsed.data.email);
    if (deliver) {
      const origin = new URL(req.url).origin;
      await sendMail({
        to: deliver.email,
        subject: "Reset your TALYX password",
        text: `Use this link within one hour to set a new password:\n${origin}${deliver.path}`,
      });
    }
  }
  return NextResponse.json({ ok: true });
}
