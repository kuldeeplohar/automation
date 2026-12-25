import type { InboundEvent } from "@/integrations/meta/webhook-parser";
import type { TxOptions } from "@/shared/db/unit-of-work";

export interface StoredWebhookEvent {
  id: string;
  dedupeKey: string;
  connectionId: string;
  workspaceId: string;
  accountId: string;
  event: InboundEvent;
  status: "RECEIVED" | "PROCESSED" | "IGNORED" | "FAILED";
  receivedAt: Date;
}

/** System-level store fed by the webhook endpoint; reads for processing are by id. */
export interface WebhookEventRepository {
  /** Returns null when the event was already stored (duplicate delivery). */
  insert(input: Omit<StoredWebhookEvent, "id" | "status">): Promise<StoredWebhookEvent | null>;
  findById(id: string): Promise<StoredWebhookEvent | null>;
  markDone(id: string, status: "PROCESSED" | "IGNORED" | "FAILED", note: string | null, at: Date): Promise<void>;
  /** Admin webhook health: counts by status since a time, no content. */
  health(since: Date): Promise<Record<string, number>>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
