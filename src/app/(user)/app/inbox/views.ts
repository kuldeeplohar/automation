import "server-only";
import type { ConversationItem } from "@/modules/inbox/components/types";
import type { ConversationSummary } from "@/modules/inbox/services/inbox.service";

export function toConversationItem(c: ConversationSummary): ConversationItem {
  return {
    id: c.id,
    accountId: c.accountId,
    platform: c.platform,
    contactId: c.contactId,
    contactName: c.contact?.name ?? (c.platform === "INSTAGRAM" ? "Instagram user" : "Facebook user"),
    lastPreview: c.lastPreview,
    lastMessageAt: c.lastMessageAt.toISOString(),
    unread: c.unread,
    status: c.status,
    windowMsLeft: c.windowMsLeft,
    optedOut: !!c.contact?.optedOut,
    pausedUntil: c.contact?.automationPausedUntil && c.contact.automationPausedUntil > new Date() ? c.contact.automationPausedUntil.toISOString() : null,
    tags: c.contact?.tags ?? [],
  };
}
