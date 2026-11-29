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
    // Development only: the link is printed so a developer can follow it.
    console.info(`[mail:dev] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
  } else {
    // No recipient or body in production logs: they can hold personal data and one-time links.
    console.warn(`[mail] no transport configured; "${mail.subject}" was not sent`);
  }
  return { delivered: false };
}

/** @deprecated Import from server/net.ts. Kept so existing imports keep working. */
export { requestMeta } from "./net";
