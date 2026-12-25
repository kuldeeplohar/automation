"use server";

import { revalidatePath } from "next/cache";
import type { RuleInput } from "@/modules/automations/schemas/automation.schemas";
import type { SimulationResult } from "@/modules/automations/services/automation.service";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

export async function saveRuleAction(input: RuleInput): Promise<ActionResult<{ id: string; conflicts: Array<{ id: string; name: string }> }>> {
  return runAction("automations.save", async () => {
    const { actor } = await requireActor();
    const res = await container().services.automations.save(actor, input);
    revalidatePath("/app/automations");
    return { id: res.rule.id, conflicts: res.conflicts };
  });
}

export async function deleteRuleAction(ruleId: string): Promise<ActionResult<undefined>> {
  return runAction("automations.delete", async () => {
    const { actor } = await requireActor();
    await container().services.automations.delete(actor, ruleId);
    revalidatePath("/app/automations");
    return undefined;
  });
}

export async function simulateRuleAction(input: { rule: RuleInput; kind: "message" | "comment"; text: string; isFirstMessage: boolean }): Promise<ActionResult<SimulationResult>> {
  return runAction("automations.simulate", async () => {
    const { actor } = await requireActor();
    return container().services.automations.simulate(actor, { rule: input?.rule, kind: input?.kind, text: input?.text ?? "", isFirstMessage: input?.isFirstMessage === true });
  });
}

export async function saveAutomationSettingsAction(input: Record<string, unknown>): Promise<ActionResult<undefined>> {
  return runAction("automations.settings", async () => {
    const { actor } = await requireActor();
    await container().services.automations.saveSettings(actor, input);
    revalidatePath("/app/automations");
    return undefined;
  });
}

export async function setAutomationStoppedAction(stopped: boolean): Promise<ActionResult<undefined>> {
  return runAction("automations.stop", async () => {
    const { actor } = await requireActor();
    await container().services.automations.setStopped(actor, stopped === true);
    revalidatePath("/app/automations");
    return undefined;
  });
}
