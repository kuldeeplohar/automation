"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function saveTemplateAction(input: { templateId: string | null; name: string; body: string; defaults: Record<string, string> }): Promise<ActionResult<{ id: string }>> {
  return runAction("templates.save", async () => {
    const { actor } = await requireActor();
    const t = await container().services.templates.save(actor, { templateId: input?.templateId ?? null, name: input?.name, body: input?.body, defaults: input?.defaults ?? {} });
    revalidatePath("/app/templates");
    return { id: t.id };
  });
}

export async function deleteTemplateAction(templateId: string): Promise<ActionResult<undefined>> {
  return runAction("templates.delete", async () => {
    const { actor } = await requireActor();
    await container().services.templates.delete(actor, templateId);
    revalidatePath("/app/templates");
    return undefined;
  });
}
