import { ForbiddenError } from "@/shared/errors";
import type { Role } from "@/modules/users/domain/user";

/**
 * The authenticated caller, built on the server from the session cookie.
 * Every service call receives one and checks role and workspace ownership.
 */
export interface Actor {
  userId: string;
  role: Role;
  sessionId: string;
  /** The workspace owned by this user that the request acts on. */
  workspaceId: string;
  ip: string;
  requestId: string;
}

export function assertAdmin(actor: Actor): void {
  if (actor.role !== "ADMIN") throw new ForbiddenError();
}

export function assertWorkspace(actor: Actor, workspaceId: string): void {
  if (actor.workspaceId !== workspaceId) throw new ForbiddenError();
}
