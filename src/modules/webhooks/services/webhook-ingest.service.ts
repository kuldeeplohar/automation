import { parseWebhook, verifySignature } from "@/integrations/meta/webhook-parser";
import type { WebhookConnectionLookup } from "@/modules/connections/repositories/meta-connection.repository";
import type { SocialAccountRepository } from "@/modules/connections/repositories/social-account.repository";
import { aad } from "@/modules/connections/services/connection.service";
import type { JobService } from "@/modules/jobs/services/job.service";
import type { Clock } from "@/shared/clock";
import type { SecretBox } from "@/shared/crypto/encryption";
import { logger } from "@/shared/logger";
import type { WebhookEventRepository } from "../repositories/webhook-event.repository";

export type IngestResult =
  | { status: "OK"; stored: number; duplicates: number; ignored: number }
  | { status: "UNKNOWN_KEY" }
  | { status: "BAD_SIGNATURE" }
  | { status: "BAD_PAYLOAD" };

/**
 * Fast path for POST /api/webhooks/meta/{key}: verify, store, enqueue,
 * answer. All real work happens later in the worker.
 */
export class WebhookIngestService {
  constructor(
    private readonly d: {
      lookup: WebhookConnectionLookup;
      accounts: SocialAccountRepository;
      events: WebhookEventRepository;
      jobs: JobService;
      secrets: SecretBox;
      clock: Clock;
    },
  ) {}

  async ingest(webhookKey: string, rawBody: Buffer, signature: string | null): Promise<IngestResult> {
    const conn = await this.d.lookup.findByWebhookKey(webhookKey);
    if (!conn || !conn.appSecretEnc || conn.status === "DISCONNECTED") return { status: "UNKNOWN_KEY" };
    const appSecret = this.d.secrets.decrypt(conn.appSecretEnc, aad.appSecret(conn.connectionId));
    if (!verifySignature(rawBody, signature, appSecret)) return { status: "BAD_SIGNATURE" };

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return { status: "BAD_PAYLOAD" };
    }
    const events = parseWebhook(payload);
    // Only accounts that belong to this connection are accepted.
    const accounts = await this.d.accounts.listForConnection(conn.workspaceId, conn.connectionId);
    let stored = 0;
    let duplicates = 0;
    let ignored = 0;
    for (const event of events) {
      const account = accounts.find((a) => a.platform === event.platform && a.externalId === event.accountExternalId);
      if (!account) {
        ignored += 1;
        logger.warn({ connectionId: conn.connectionId, platform: event.platform }, "Webhook event for an account outside this connection");
        continue;
      }
      // Echoes of our own messages and the account's own comments never trigger anything (no loops).
      if (event.isEcho || event.senderId === account.externalId || event.senderId === account.linkedPageId) {
        ignored += 1;
        continue;
      }
      const dedupeKey = `${conn.connectionId}:${event.kind}:${event.externalId}`;
      const row = await this.d.events.insert({ dedupeKey, connectionId: conn.connectionId, workspaceId: conn.workspaceId, accountId: account.id, event, receivedAt: this.d.clock.now() });
      if (!row) {
        duplicates += 1;
        continue;
      }
      stored += 1;
      await this.d.jobs.enqueue({ type: "webhook.process", payload: { eventId: row.id }, runAt: this.d.clock.now(), idempotencyKey: `webhook:${dedupeKey}`, workspaceId: conn.workspaceId, connectionId: conn.connectionId, maxAttempts: 3 });
    }
    return { status: "OK", stored, duplicates, ignored };
  }
}
