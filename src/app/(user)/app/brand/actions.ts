"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { BrandProfileInput } from "@/modules/users/schemas/brand.schemas";
import type { ActionResult } from "@/shared/result";

export async function saveBrandProfileAction(input: BrandProfileInput): Promise<ActionResult<undefined>> {
  return runAction("brand.save", async () => {
    const { actor } = await requireActor();
    const { services } = container();
    await services.workspaces.updateBrandProfile(
      actor,
      {
        businessName: input?.businessName,
        industry: input?.industry,
        products: input?.products,
        audience: input?.audience,
        tone: input?.tone,
        language: input?.language,
        colours: input?.colours,
        logoMediaId: input?.logoMediaId ?? null,
        bannedWords: input?.bannedWords,
        requiredDisclaimers: input?.requiredDisclaimers,
      },
      async (id) => !!(await services.media.get(actor, id).catch(() => null)),
    );
    revalidatePath("/app/brand");
    return undefined;
  });
}

export async function saveWorkspaceSettingsAction(input: { name: string; timezone: string }): Promise<ActionResult<undefined>> {
  return runAction("workspace.save", async () => {
    const { actor } = await requireActor();
    await container().services.workspaces.updateSettings(actor, { name: input?.name, timezone: input?.timezone });
    revalidatePath("/", "layout");
    return undefined;
  });
}
