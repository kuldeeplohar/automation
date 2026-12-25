"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { container } from "@/server/container";
import { requireAdminActor } from "@/server/session";
import type { ActionResult } from "@/shared/result";

// Every admin action re-checks the ADMIN role on the server.

export async function setUserStatusAction(userId: string, status: "ACTIVE" | "SUSPENDED"): Promise<ActionResult<undefined>> {
  return runAction("admin.userStatus", async () => {
    const { actor } = await requireAdminActor();
    await container().services.admin.setUserStatus(actor, userId, status);
    revalidatePath("/admin/users");
    return undefined;
  });
}

export async function changePlanAction(userId: string, planId: string): Promise<ActionResult<undefined>> {
  return runAction("admin.changePlan", async () => {
    const { actor } = await requireAdminActor();
    await container().services.admin.changePlan(actor, userId, planId);
    revalidatePath("/admin/users");
    return undefined;
  });
}

export async function savePlanAction(input: Record<string, unknown>): Promise<ActionResult<undefined>> {
  return runAction("admin.savePlan", async () => {
    const { actor } = await requireAdminActor();
    await container().services.admin.savePlan(actor, input);
    revalidatePath("/admin/plans");
    return undefined;
  });
}

export async function requeueJobAction(jobId: string): Promise<ActionResult<undefined>> {
  return runAction("admin.requeue", async () => {
    const { actor } = await requireAdminActor();
    await container().services.admin.requeueJob(actor, jobId);
    revalidatePath("/admin/jobs");
    return undefined;
  });
}

export async function saveFlagsAction(input: Record<string, boolean>): Promise<ActionResult<undefined>> {
  return runAction("admin.flags", async () => {
    const { actor } = await requireAdminActor();
    await container().services.platform.setFlags(actor, input);
    revalidatePath("/admin/flags");
    return undefined;
  });
}

export async function saveAnnouncementAction(input: { title: string; body: string; tone: "info" | "warning"; active: boolean; expiresAt: string | null }): Promise<ActionResult<undefined>> {
  return runAction("admin.announcement", async () => {
    const { actor } = await requireAdminActor();
    await container().services.platform.setAnnouncement(actor, input);
    revalidatePath("/", "layout");
    return undefined;
  });
}
