"use server";

import type { ConversationItem, MessageItem } from "@/modules/inbox/components/types";
import type { ConversationSummary } from "@/modules/inbox/services/inbox.service";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";
import { toConversationItem } from "./views";

export async function loadThreadAction(conversationId: string): Promise<ActionResult<{ conversation: ConversationItem; messages: MessageItem[] }>> {
  return runAction("inbox.thread", async () => {
    const { actor } = await requireActor();
    const res = await container().services.inbox.thread(actor, String(conversationId), { limit: 100 });
    return {
      conversation: toConversationItem(res.conversation as ConversationSummary),
      messages: res.messages.items
        .slice()
        .reverse()
        .map((m) => ({ id: m.id, direction: m.direction, kind: m.kind, body: m.body, status: m.status, sentBy: m.sentBy, error: m.error, createdAt: m.createdAt.toISOString() })),
    };
  });
}

export async function sendReplyAction(input: { conversationId: string; text: string; useHumanAgentTag: boolean }): Promise<ActionResult<undefined>> {
  return runAction("inbox.send", async () => {
    const { actor } = await requireActor();
    await container().services.inbox.send(actor, { conversationId: input?.conversationId, text: input?.text, useHumanAgentTag: input?.useHumanAgentTag === true });
    return undefined;
  });
}

export async function takeoverAction(contactId: string, hours: number): Promise<ActionResult<undefined>> {
  return runAction("inbox.takeover", async () => {
    const { actor } = await requireActor();
    await container().services.inbox.setTakeover(actor, String(contactId), Number(hours));
    return undefined;
  });
}

export async function setTagsAction(contactId: string, tags: string[]): Promise<ActionResult<undefined>> {
  return runAction("inbox.tags", async () => {
    const { actor } = await requireActor();
    await container().services.inbox.setTags(actor, { contactId, tags: Array.isArray(tags) ? tags : [] });
    return undefined;
  });
}

export async function setConversationStatusAction(conversationId: string, status: "OPEN" | "CLOSED"): Promise<ActionResult<undefined>> {
  return runAction("inbox.status", async () => {
    const { actor } = await requireActor();
    await container().services.inbox.setStatus(actor, String(conversationId), status);
    return undefined;
  });
}
