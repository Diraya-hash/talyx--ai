import { AppShell } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status";
import { ApiButton } from "@/components/workflow/api-button";
import { ApiForm } from "@/components/workflow/api-form";
import { formatDate } from "@/lib/i18n";
import { pageContext } from "@/server/page";
import { myAccount } from "@/server/services/users";

export default async function AccountPage() {
  const { ctx, db, t, locale } = await pageContext();
  const me = await myAccount(db, ctx);
  const ta = t.account;
  const when = (d: Date) => `${formatDate(locale, d)} ${d.toISOString().slice(11, 16)}`;

  return (
    <AppShell title={ta.title} subtitle={ta.subtitle}>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{ta.profile}</CardTitle>
              <CardDescription dir="ltr" className="text-start">{me.email}</CardDescription>
            </div>
            <StatusBadge status="active" label={t.roles[ctx.role]} />
          </CardHeader>
          <CardContent>
            <ApiForm
              method="PATCH"
              path="account"
              submitLabel={t.common.save}
              fields={[
                { name: "displayName", label: ta.displayName, required: true, defaultValue: me.displayName ?? "" },
                { name: "locale", label: ta.language, type: "select", required: true, defaultValue: me.locale ?? "en", options: [{ value: "en", label: "English" }, { value: "ar", label: "العربية" }] },
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>{ta.password}</CardTitle>
              <CardDescription>{ta.passwordHint}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ApiForm
              path="account/password"
              submitLabel={t.common.save}
              columns={1}
              fields={[
                { name: "currentPassword", label: ta.currentPassword, type: "password", required: true },
                { name: "newPassword", label: ta.newPassword, type: "password", required: true },
              ]}
            />
          </CardContent>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>{ta.sessions}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2" data-testid="sessions">
            {me.sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-bg-border px-3 py-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-fg" dir="ltr">
                  {s.userAgent ?? "—"} {s.ip ? `(${s.ip})` : ""}
                </span>
                <span className="text-fg-muted">
                  {ta.started}: {when(s.createdAt)}
                </span>
                <span className="text-fg-muted">
                  {ta.lastActive}: {when(s.lastSeenAt)}
                </span>
                {s.current ? <StatusBadge status="active" label={ta.thisDevice} /> : <ApiButton path={`account/sessions/${s.id}/revoke`} label={ta.revoke} variant="ghost" />}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
