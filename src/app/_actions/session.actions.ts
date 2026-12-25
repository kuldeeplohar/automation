"use server";

import { redirect } from "next/navigation";
import { container } from "@/server/container";
import { clearSessionCookie, readSessionToken } from "@/server/session";
import { connectDb } from "@/shared/db/connection";
import { logger } from "@/shared/logger";

export async function logoutAction(): Promise<void> {
  try {
    await connectDb();
    await container().services.auth.logout(await readSessionToken());
  } catch (err) {
    logger.error({ err }, "Logout failed; clearing cookie anyway");
  }
  await clearSessionCookie();
  redirect("/login");
}
