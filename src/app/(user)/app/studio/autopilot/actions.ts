"use server";

import { revalidatePath } from "next/cache";
import type { AutopilotInput } from "@/modules/ai/schemas/autopilot.schemas";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function saveAutopilotAction(input: AutopilotInput): Promise<ActionResult<undefined>> {
  return runAction("autopilot.save", async () => {
    const { actor } = await requireActor();
    await container().services.autopilot.save(actor, {
      enabled: input?.enabled,
      topics: input?.topics,
      days: input?.days,
      times: input?.times,
      targets: input?.targets,
      mode: input?.mode,
      dailyCap: input?.dailyCap,
      language: input?.language ?? null,
      confirmAutoPublish: input?.confirmAutoPublish,
    });
    revalidatePath("/app/studio/autopilot");
    return undefined;
  });
}

export async function setAutopilotPausedAction(paused: boolean): Promise<ActionResult<undefined>> {
  return runAction("autopilot.pause", async () => {
    const { actor } = await requireActor();
    await container().services.autopilot.setPaused(actor, paused === true);
    revalidatePath("/app/studio/autopilot");
    return undefined;
  });
}
