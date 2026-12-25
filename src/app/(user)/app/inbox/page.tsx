import type { Metadata } from "next";
import { Inbox } from "@/modules/inbox/components/inbox";
import type { InboxActions } from "@/modules/inbox/components/types";
import { container } from "@/server/container";
import { getT } from "@/server/i18n";
import { actorForPage, requireUserPage } from "@/server/session";
import { PageHeader } from "@/shared/ui/section";
import { loadThreadAction, sendReplyAction, setConversationStatusAction, setTagsAction, takeoverAction } from "./actions";
import { toConversationItem } from "./views";

export const metadata: Metadata = { title: "Inbox" };

const actions = { thread: loadThreadAction, send: sendReplyAction, takeover: takeoverAction, setTags: setTagsAction, setStatus: setConversationStatusAction } as InboxActions;

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ conversation?: string }> }) {
  const current = await requireUserPage();
  const actor = await actorForPage(current);
  const { services } = container();
  const [{ t }, { conversation }, list, overview, settings] = await Promise.all([getT(), searchParams, services.inbox.conversations(actor, {}, { limit: 50 }), services.connections.overview(actor), services.automations.getSettings(actor)]);
  return (
    <>
      <PageHeader title={t("inbox.title")} />
      <Inbox
        conversations={list.items.map(toConversationItem)}
        accounts={overview.accounts.filter((a) => a.status !== "REMOVED").map((a) => ({ id: a.id, label: a.platform === "INSTAGRAM" && a.username ? `@${a.username}` : a.name }))}
        initialId={typeof conversation === "string" && /^[a-f\d]{24}$/i.test(conversation) ? conversation : null}
        humanTagApproved={settings.humanAgentTagApproved}
        timezone={current.workspace.timezone}
        actions={actions}
      />
    </>
  );
}
