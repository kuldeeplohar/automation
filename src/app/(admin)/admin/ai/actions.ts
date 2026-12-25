"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireAdminActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function saveAiSettingsAction(input: { textModel: string; bulkModel: string; imageModel: string; moderationModel: string; apiKey: string }): Promise<ActionResult<undefined>> {
  return runAction("admin.aiSettings.save", async () => {
    const { actor } = await requireAdminActor();
    await container().services.aiSettings.update(actor, {
      textModel: input?.textModel,
      bulkModel: input?.bulkModel,
      imageModel: input?.imageModel,
      moderationModel: input?.moderationModel,
      apiKey: input?.apiKey || undefined,
    });
    revalidatePath("/admin/ai");
    return undefined;
  });
}

export async function testAiSettingsAction(): Promise<ActionResult<{ ok: boolean; checks: Array<{ label: string; ok: boolean; detail: string }> }>> {
  return runAction("admin.aiSettings.test", async () => {
    const { actor } = await requireAdminActor();
    return container().services.aiSettings.test(actor);
  });
}
