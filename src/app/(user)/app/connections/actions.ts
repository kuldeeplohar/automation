"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireActor } from "@/server/session";
import { ValidationError } from "@/shared/errors";
import type { ActionResult } from "@/shared/result";

// Each action re-checks the session and passes only the expected fields to the service.

const done = () => {
  revalidatePath("/app/connections");
  return undefined;
};

export async function startConnectionAction(): Promise<ActionResult<undefined>> {
  return runAction("connections.start", async () => {
    const { actor } = await requireActor();
    await container().services.connections.start(actor);
    return done();
  });
}

export async function saveChecklistAction(input: { bmAdmin: boolean; page: boolean; igProfessional: boolean }): Promise<ActionResult<undefined>> {
  return runAction("connections.checklist", async () => {
    const { actor } = await requireActor();
    await container().services.connections.saveChecklist(actor, { bmAdmin: input?.bmAdmin, page: input?.page, igProfessional: input?.igProfessional });
    return done();
  });
}

export async function goToStepAction(step: string): Promise<ActionResult<undefined>> {
  return runAction("connections.goToStep", async () => {
    const { actor } = await requireActor();
    await container().services.connections.goToStep(actor, step);
    return done();
  });
}

export async function saveFeaturesAction(input: { features: string[] }): Promise<ActionResult<undefined>> {
  return runAction("connections.features", async () => {
    const { actor } = await requireActor();
    await container().services.connections.saveFeatures(actor, { features: input?.features });
    return done();
  });
}

export async function saveCredentialsAction(input: { appId: string; appSecret: string; accessToken: string }): Promise<ActionResult<undefined>> {
  return runAction("connections.credentials", async () => {
    const { actor } = await requireActor();
    await container().services.connections.saveCredentials(actor, { appId: input?.appId, appSecret: input?.appSecret, accessToken: input?.accessToken });
    return done();
  });
}

export async function validateConnectionAction(): Promise<ActionResult<undefined>> {
  return runAction("connections.validate", async () => {
    const { actor } = await requireActor();
    await container().services.connections.validate(actor);
    return done();
  });
}

export async function selectAssetsAction(input: { pageIds: string[]; instagramIds: string[] }): Promise<ActionResult<undefined>> {
  return runAction("connections.select", async () => {
    const { actor } = await requireActor();
    await container().services.connections.selectAssets(actor, { pageIds: input?.pageIds, instagramIds: input?.instagramIds });
    return done();
  });
}

export async function subscribeWebhooksAction(): Promise<ActionResult<{ subscribed: number; skipped: string | null }>> {
  return runAction("connections.subscribe", async () => {
    const { actor } = await requireActor();
    const res = await container().services.connections.subscribeWebhooks(actor);
    revalidatePath("/app/connections");
    return res;
  });
}

export async function configureAppWebhookAction(): Promise<ActionResult<undefined>> {
  return runAction("connections.configureAppWebhook", async () => {
    const { actor } = await requireActor();
    await container().services.connections.configureAppWebhook(actor);
    return done();
  });
}

export async function runCapabilityTestAction(): Promise<ActionResult<undefined>> {
  return runAction("connections.test", async () => {
    const { actor } = await requireActor();
    await container().services.connections.runCapabilityTest(actor);
    return done();
  });
}

export async function declareAdvancedAccessAction(input: { accountId: string; feature: string; confirm: true }): Promise<ActionResult<undefined>> {
  return runAction("connections.declareAdvancedAccess", async () => {
    const { actor } = await requireActor();
    await container().services.connections.declareAdvancedAccess(actor, { accountId: input?.accountId, feature: input?.feature, confirm: input?.confirm });
    return done();
  });
}

export async function updateTokenAction(input: { accessToken: string }): Promise<ActionResult<undefined>> {
  return runAction("connections.updateToken", async () => {
    const { actor } = await requireActor();
    await container().services.connections.updateToken(actor, { accessToken: input?.accessToken });
    return done();
  });
}

export async function disconnectAction(): Promise<ActionResult<undefined>> {
  return runAction("connections.disconnect", async () => {
    const { actor } = await requireActor();
    await container().services.connections.disconnect(actor);
    return done();
  });
}

export async function startLiveTestAction(input: { accountId: string; feature: string; confirmNoRole: true }): Promise<ActionResult<undefined>> {
  return runAction("connections.startLiveTest", async () => {
    const { actor } = await requireActor();
    if (input?.confirmNoRole !== true) throw new ValidationError("Confirm that the tester has no role on your app.");
    if (!["MESSENGER", "IG_MESSAGES", "IG_COMMENT_WEBHOOKS"].includes(String(input?.feature))) throw new ValidationError("This feature has no live test.");
    await container().services.capabilities.startLiveTest(actor.workspaceId, String(input?.accountId), input.feature as "MESSENGER");
    return done();
  });
}
