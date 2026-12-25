import type { Actor } from "@/modules/auth/domain/actor";

export function actorFor(u: { user: { id: string; role: "ADMIN" | "USER" }; sessionId: string; workspace: { id: string } }): Actor {
  return { userId: u.user.id, role: u.user.role, sessionId: u.sessionId, workspaceId: u.workspace.id, ip: "127.0.0.1", requestId: "test" };
}
