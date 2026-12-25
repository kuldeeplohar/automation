"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { clearSessionCookie, requireActor } from "@/server/session";
import type { ChangePasswordInput, DeleteAccountInput, ProfileInput } from "@/modules/auth/schemas/auth.schemas";
import type { ActionResult } from "@/shared/result";

export async function updateProfileAction(input: ProfileInput): Promise<ActionResult<undefined>> {
  return runAction("account.updateProfile", async (meta) => {
    const { actor } = await requireActor();
    await container().services.account.updateProfile(actor.userId, { name: input?.name, locale: input?.locale }, meta);
    revalidatePath("/", "layout");
    return undefined;
  });
}

export async function changePasswordAction(input: ChangePasswordInput): Promise<ActionResult<undefined>> {
  return runAction("auth.changePassword", async (meta) => {
    const { actor } = await requireActor();
    await container().services.auth.changePassword(
      actor.userId,
      actor.sessionId,
      { currentPassword: input?.currentPassword, newPassword: input?.newPassword, confirmPassword: input?.confirmPassword },
      meta,
    );
    revalidatePath("/app/settings");
    return undefined;
  });
}

export async function revokeSessionAction(sessionId: string): Promise<ActionResult<undefined>> {
  return runAction("auth.revokeSession", async (meta) => {
    const { actor } = await requireActor();
    await container().services.auth.revokeSession(actor.userId, String(sessionId), meta);
    revalidatePath("/app/settings");
    return undefined;
  });
}

export async function revokeOtherSessionsAction(): Promise<ActionResult<{ count: number }>> {
  return runAction("auth.revokeOtherSessions", async (meta) => {
    const { actor } = await requireActor();
    const count = await container().services.auth.revokeOtherSessions(actor.userId, actor.sessionId, meta);
    revalidatePath("/app/settings");
    return { count };
  });
}

export async function deleteAccountAction(input: DeleteAccountInput): Promise<ActionResult<undefined>> {
  const result = await runAction("account.delete", async (meta) => {
    const { actor } = await requireActor();
    await container().services.account.deleteAccount(actor.userId, { password: input?.password, confirm: input?.confirm }, meta);
    return undefined;
  });
  if (!result.ok) return result;
  await clearSessionCookie();
  redirect("/?deleted=1");
}
