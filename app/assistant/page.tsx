import { AppShell } from "@/components/layout/app-shell";
import { pageContext } from "@/server/page";
import { aiEnabled } from "@/server/ai/assistant";
import { AssistantChat } from "./chat";

export default async function AssistantPage() {
  const { t } = await pageContext();
  return (
    <AppShell title={t.ai.title} subtitle={t.ai.subtitle}>
      <AssistantChat enabled={aiEnabled()} />
    </AppShell>
  );
}
