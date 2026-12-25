"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function replyToCommentAction(input: { messageId: string; kind: "PUBLIC_REPLY" | "PRIVATE_REPLY"; text: string }): Promise<ActionResult<undefined>> {
  return runAction("comments.reply", async () => {
    const { actor } = await requireActor();
    await container().services.inbox.replyToComment(actor, { messageId: input?.messageId, kind: input?.kind, text: input?.text });
    revalidatePath("/app/comments");
    return undefined;
  });
}
