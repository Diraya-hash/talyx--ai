// Outbound mail. TALYX has no email provider configured: choosing one (SMTP
// relay, SES, Microsoft Graph, ...) is a deployment decision. Until then:
// - administrators copy invitation / reset links from the admin console;
// - in development, self-service reset links are written to the server log.

export type Mail = { to: string; subject: string; text: string };

export function mailConfigured(): boolean {
  return false;
}

export async function sendMail(mail: Mail): Promise<{ delivered: boolean }> {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[mail:dev] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
  } else {
    console.warn(`[mail] no transport configured; message to ${mail.to} was not sent`);
  }
  return { delivered: false };
}

/** Client IP and user agent for rate limiting and session records (first X-Forwarded-For hop). */
export function requestMeta(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  return {
    ip: (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip"))?.trim() || null,
    userAgent: req.headers.get("user-agent"),
  };
}
