import { parseSignedRequest } from "@/integrations/meta/signed-request";
import type { WebhookConnectionLookup } from "@/modules/connections/repositories/meta-connection.repository";
import { aad } from "@/modules/connections/services/connection.service";
import type { InboxDeletionRepository } from "@/modules/inbox/repositories/inbox.repository";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Clock } from "@/shared/clock";
import type { SecretBox } from "@/shared/crypto/encryption";
import { hashToken, randomToken } from "@/shared/crypto/tokens";
import type { DeletionRequestRepository } from "../repositories/deletion-request.repository";

/**
 * Meta's data-deletion callback. Each connection has its own callback URL
 * (its app secret signs the request). The person's messages and contact
 * record are deleted at once; Meta gets a status URL and confirmation code.
 */
export class DataDeletionService {
  constructor(
    private readonly d: {
      lookup: WebhookConnectionLookup;
      inbox: InboxDeletionRepository;
      requests: DeletionRequestRepository;
      secrets: SecretBox;
      audit: AuditService;
      clock: Clock;
      appUrl: string;
    },
  ) {}

  async handle(webhookKey: string, signedRequest: string): Promise<{ status: "OK"; url: string; confirmation_code: string } | { status: "UNKNOWN_KEY" | "BAD_SIGNATURE" }> {
    const conn = await this.d.lookup.findByWebhookKey(webhookKey);
    if (!conn || !conn.appSecretEnc) return { status: "UNKNOWN_KEY" };
    const payload = parseSignedRequest(signedRequest, this.d.secrets.decrypt(conn.appSecretEnc, aad.appSecret(conn.connectionId)));
    if (!payload || typeof payload.user_id !== "string" || !payload.user_id) return { status: "BAD_SIGNATURE" };
    const deleted = await this.d.inbox.deleteByScopedUserId(conn.workspaceId, payload.user_id);
    const code = randomToken(16);
    const now = this.d.clock.now();
    await this.d.requests.create({ code, workspaceId: conn.workspaceId, userIdHash: hashToken(payload.user_id), deletedContacts: deleted, completedAt: now });
    await this.d.audit.record({ workspaceId: conn.workspaceId, action: "privacy.data_deletion_request", metadata: { deletedContacts: deleted } });
    return { status: "OK", url: `${this.d.appUrl}/data-deletion/status?code=${code}`, confirmation_code: code };
  }

  status(code: string) {
    return this.d.requests.findByCode(code);
  }
}
