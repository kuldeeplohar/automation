export interface AuditTarget {
  type: string;
  id: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  workspaceId: string | null;
  action: string;
  target: AuditTarget | null;
  ip: string | null;
  /** Never contains secrets or message bodies: callers pass ids and flags only. */
  metadata: Record<string, string | number | boolean | null>;
  createdAt: Date;
}

export type NewAuditLog = Omit<AuditLog, "id" | "createdAt">;
