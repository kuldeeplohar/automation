import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Actor } from "@/modules/auth/domain/actor";
import type { AuthenticatedSession } from "@/modules/auth/services/auth.service";
import type { Workspace } from "@/modules/users/domain/workspace";
import { sessionCookieName, sessionCookieOptions } from "@/shared/auth/cookies";
import { connectDb } from "@/shared/db/connection";
import { getEnv } from "@/shared/env";
import { ForbiddenError, UnauthenticatedError } from "@/shared/errors";
import { container } from "./container";
import { getRequestMeta } from "./request";

export interface CurrentUser extends AuthenticatedSession {
  workspace: Workspace;
}

export async function readSessionToken(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(sessionCookieName(getEnv().APP_URL))?.value;
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const env = getEnv();
  (await cookies()).set(sessionCookieName(env.APP_URL), token, sessionCookieOptions(env.APP_URL, expiresAt));
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(sessionCookieName(getEnv().APP_URL));
}

/** Validated session for this request (memoised per request). The real security check. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = await readSessionToken();
  if (!token) return null;
  await connectDb();
  const { services } = container();
  const auth = await services.auth.authenticate(token);
  if (!auth) return null;
  const workspace = await services.workspaces.primaryForUser(auth.user.id);
  return { ...auth, workspace };
});

function toActor(current: CurrentUser, meta: { ip: string; requestId: string }): Actor {
  return {
    userId: current.user.id,
    role: current.user.role,
    sessionId: current.session.id,
    workspaceId: current.workspace.id,
    ip: meta.ip,
    requestId: meta.requestId,
  };
}

/** For pages and layouts: redirect to login when there is no valid session. */
export async function requireUserPage(): Promise<CurrentUser> {
  const current = await getCurrentUser();
  if (!current) redirect("/login?next=/app");
  return current;
}

export async function requireAdminPage(): Promise<CurrentUser> {
  const current = await getCurrentUser();
  if (!current) redirect("/login?next=/admin");
  if (current.user.role !== "ADMIN") redirect("/app");
  return current;
}

/** For Server Actions and route handlers: throw typed errors instead of redirecting. */
export async function requireActor(): Promise<{ actor: Actor; current: CurrentUser }> {
  const current = await getCurrentUser();
  if (!current) throw new UnauthenticatedError();
  return { actor: toActor(current, await getRequestMeta()), current };
}

export async function requireAdminActor(): Promise<{ actor: Actor; current: CurrentUser }> {
  const result = await requireActor();
  if (result.actor.role !== "ADMIN") throw new ForbiddenError();
  return result;
}

export async function actorForPage(current: CurrentUser): Promise<Actor> {
  return toActor(current, await getRequestMeta());
}
