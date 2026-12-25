"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function markAllReadAction(): Promise<ActionResult<undefined>> {
  return runAction("notifications.markAll", async () => {
    const { actor } = await requireActor();
    await container().services.notifications.markRead(actor.workspaceId, "all");
    revalidatePath("/app", "layout");
    return undefined;
  });
}
