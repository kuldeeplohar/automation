import type { TxOptions } from "@/shared/db/unit-of-work";
import type { CapabilityMap } from "../domain/capability";
import type { SocialAccount, SocialAccountStatus } from "../domain/connection";
import type { Platform } from "../domain/features";

export interface NewSocialAccount {
  platform: Platform;
  externalId: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  linkedPageId: string | null;
  pageTokenEnc: string | null;
  pageTasks: string[];
  capabilities: CapabilityMap;
}

export interface SocialAccountRepository {
  /** Insert or refresh accounts for this connection and mark them claimed and active. */
  upsertMany(workspaceId: string, connectionId: string, accounts: NewSocialAccount[], opts?: TxOptions): Promise<SocialAccount[]>;
  listForWorkspace(workspaceId: string, opts?: { includeRemoved?: boolean }): Promise<SocialAccount[]>;
  listForConnection(workspaceId: string, connectionId: string): Promise<SocialAccount[]>;
  findById(workspaceId: string, accountId: string): Promise<SocialAccount | null>;
  getPageTokenEnc(workspaceId: string, accountId: string): Promise<string | null>;
  updateCapabilities(workspaceId: string, accountId: string, capabilities: CapabilityMap, opts?: TxOptions): Promise<void>;
  updatePageToken(workspaceId: string, accountId: string, pageTokenEnc: string, pageTasks: string[]): Promise<void>;
  setStatusForConnection(workspaceId: string, connectionId: string, status: SocialAccountStatus, opts?: TxOptions): Promise<void>;
  /** Releases accounts not in the list (unclaimed, token erased). */
  releaseExcept(workspaceId: string, connectionId: string, keep: Array<{ platform: Platform; externalId: string }>, opts?: TxOptions): Promise<void>;
  releaseAllForConnection(workspaceId: string, connectionId: string, opts?: TxOptions): Promise<void>;
  countActive(workspaceId: string): Promise<number>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}

/**
 * Cross-tenant check used only to stop one Page or Instagram account being
 * connected to two workspaces. Returns workspace ids, never account data.
 */
export interface SocialAccountClaimRepository {
  findClaims(platform: Platform, externalIds: string[]): Promise<Array<{ externalId: string; workspaceId: string }>>;
}
