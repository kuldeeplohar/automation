"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

const refresh = (postId: string) => {
  revalidatePath(`/app/posts/${postId}`);
  revalidatePath("/app/calendar");
};

export async function unschedulePostAction(postId: string): Promise<ActionResult<undefined>> {
  const res = await runAction("posts.unschedule", async () => {
    const { actor } = await requireActor();
    await container().services.posts.unschedule(actor, postId);
    refresh(postId);
    return undefined;
  });
  if (res.ok) redirect(`/app/compose?post=${postId}`);
  return res;
}

export async function cancelPostAction(postId: string): Promise<ActionResult<undefined>> {
  return runAction("posts.cancel", async () => {
    const { actor } = await requireActor();
    await container().services.posts.cancel(actor, postId);
    refresh(postId);
    return undefined;
  });
}

export async function duplicatePostAction(postId: string): Promise<ActionResult<undefined>> {
  let newId = "";
  const res = await runAction("posts.duplicate", async () => {
    const { actor } = await requireActor();
    newId = (await container().services.posts.duplicate(actor, postId)).id;
    return undefined;
  });
  if (res.ok) redirect(`/app/compose?post=${newId}`);
  return res;
}

export async function deletePostAction(postId: string): Promise<ActionResult<undefined>> {
  const res = await runAction("posts.delete", async () => {
    const { actor } = await requireActor();
    await container().services.posts.delete(actor, postId);
    revalidatePath("/app/calendar");
    return undefined;
  });
  if (res.ok) redirect("/app/calendar");
  return res;
}

export async function retryTargetAction(postId: string, targetId: string): Promise<ActionResult<undefined>> {
  return runAction("posts.retryTarget", async () => {
    const { actor } = await requireActor();
    await container().services.posts.retryTarget(actor, targetId);
    refresh(postId);
    return undefined;
  });
}

export async function resolveReviewAction(postId: string, input: { targetId: string; resolution: "MARK_PUBLISHED" | "RETRY"; permalink: string | null; confirm: true }): Promise<ActionResult<undefined>> {
  return runAction("posts.resolveReview", async () => {
    const { actor } = await requireActor();
    await container().services.posts.resolveReview(actor, { targetId: input?.targetId, resolution: input?.resolution, permalink: input?.permalink || null, confirm: input?.confirm });
    refresh(postId);
    return undefined;
  });
}

export async function approvePostAction(postId: string, scheduledLocal: string): Promise<ActionResult<undefined>> {
  return runAction("posts.approve", async () => {
    const { actor } = await requireActor();
    await container().services.posts.schedule(actor, { postId, scheduledLocal });
    refresh(postId);
    return undefined;
  });
}
