import type { TxOptions } from "@/shared/db/unit-of-work";
import type { ConnectionStatus, MetaConnection, WizardState } from "../domain/connection";

export interface EncryptedConnectionSecrets {
  appId: string | null;
  appSecretEnc: string | null;
  tokenEnc: string | null;
  verifyTokenEnc: string;
}

/** Tenant-scoped: every method takes the workspace id. */
export interface MetaConnectionRepository {
  createDraft(input: { workspaceId: string; webhookKey: string; verifyTokenEnc: string; graphVersion: string; wizard: WizardState }, opts?: TxOptions): Promise<MetaConnection>;
  /** Encrypt-with-id flow: the verify token is bound to the connection id, so it is set right after insert. */
  setVerifyToken(workspaceId: string, connectionId: string, verifyTokenEnc: string, opts?: TxOptions): Promise<void>;
  findCurrent(workspaceId: string): Promise<MetaConnection | null>;
  findById(workspaceId: string, connectionId: string): Promise<MetaConnection | null>;
  updateWizard(workspaceId: string, connectionId: string, wizard: WizardState, opts?: TxOptions): Promise<MetaConnection | null>;
  saveCredentials(
    workspaceId: string,
    connectionId: string,
    input: { appId: string; appSecretEnc: string; appSecretMask: string; tokenEnc: string; tokenMask: string },
  ): Promise<void>;
  saveToken(workspaceId: string, connectionId: string, input: { tokenEnc: string; tokenMask: string }): Promise<void>;
  updateTokenInfo(workspaceId: string, connectionId: string, input: { scopes: string[]; tokenExpiresAt: Date | null; systemUserId: string | null }, opts?: TxOptions): Promise<void>;
  setStatus(workspaceId: string, connectionId: string, status: ConnectionStatus, reason: string | null, checkedAt?: Date, opts?: TxOptions): Promise<void>;
  getSecrets(workspaceId: string, connectionId: string): Promise<EncryptedConnectionSecrets | null>;
  /** Marks disconnected and erases the stored secrets. */
  disconnect(workspaceId: string, connectionId: string, opts?: TxOptions): Promise<void>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}

export interface WebhookConnectionRef {
  connectionId: string;
  workspaceId: string;
  appSecretEnc: string | null;
  verifyTokenEnc: string;
  status: ConnectionStatus;
}

/** System access used by the webhook endpoint: lookup by the unguessable key in the URL only. */
export interface WebhookConnectionLookup {
  findByWebhookKey(webhookKey: string): Promise<WebhookConnectionRef | null>;
}

export interface HealthCheckTarget {
  connectionId: string;
  workspaceId: string;
}

/** System access for the daily health check (worker). Returns ids only. */
export interface ConnectionHealthRepository {
  listDue(checkedBefore: Date, limit: number): Promise<HealthCheckTarget[]>;
}

export interface AdminConnectionView {
  connectionId: string;
  workspaceId: string;
  appId: string | null;
  status: string;
  statusReason: string | null;
  lastCheckedAt: Date | null;
  tokenExpiresAt: Date | null;
  scopesCount: number;
  accounts: number;
  updatedAt: Date;
}

/** Admin-only health view. Never selects secrets, tokens or verify tokens. */
export interface AdminConnectionRepository {
  list(filter: { status?: string }, limit: number): Promise<AdminConnectionView[]>;
  countByStatus(): Promise<Record<string, number>>;
}
