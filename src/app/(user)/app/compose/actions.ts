"use server";

import { revalidatePath } from "next/cache";
import type { DraftInput, PostView, ValidationView } from "@/modules/posts/components/types";
import { toPostView } from "./post-view";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import { localToUtc } from "@/shared/time";
import type { ActionResult } from "@/shared/result";

export async function saveDraftAction(input: DraftInput): Promise<ActionResult<PostView>> {
  return runAction("posts.saveDraft", async () => {
    const { actor } = await requireActor();
    const post = await container().services.posts.saveDraft(actor, {
      postId: input?.postId ?? null,
      content: input?.content ?? "",
      link: input?.link ?? null,
      mediaIds: input?.mediaIds ?? [],
      altText: input?.altText ?? null,
      targets: (input?.targets ?? []).map((t) => ({ socialAccountId: t?.socialAccountId, format: t?.format, captionOverride: t?.captionOverride ?? null })),
      scheduledLocal: input?.scheduledLocal ?? null,
    });
    return toPostView(post);
  });
}

export async function validatePostAction(postId: string, scheduledLocal: string | null): Promise<ActionResult<ValidationView>> {
  return runAction("posts.validate", async () => {
    const { actor, current } = await requireActor();
    const at = scheduledLocal ? localToUtc(String(scheduledLocal), current.workspace.timezone) : null;
    const v = await container().services.posts.validate(actor, postId, at);
    return { ok: v.ok, post: v.post, targets: v.targets.map((t) => ({ socialAccountId: t.socialAccountId, accountName: t.accountName, issues: t.issues })) };
  });
}

export async function schedulePostAction(input: { postId: string; scheduledLocal: string }): Promise<ActionResult<PostView>> {
  return runAction("posts.schedule", async () => {
    const { actor } = await requireActor();
    const post = await container().services.posts.schedule(actor, { postId: input?.postId, scheduledLocal: input?.scheduledLocal });
    revalidatePath("/app/calendar");
    return toPostView(post);
  });
}

export async function publishNowAction(postId: string): Promise<ActionResult<PostView>> {
  return runAction("posts.publishNow", async () => {
    const { actor } = await requireActor();
    const post = await container().services.posts.publishNow(actor, postId);
    revalidatePath("/app/calendar");
    return toPostView(post);
  });
}
