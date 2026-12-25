import type { SecretBox } from "@/shared/crypto/encryption";
import { safeEqual } from "@/shared/crypto/tokens";
import type { WebhookConnectionLookup } from "@/modules/connections/repositories/meta-connection.repository";
import { aad } from "@/modules/connections/services/connection.service";

/**
 * Answers Meta's webhook subscription check (GET with hub.* params) for the
 * connection identified by the unguessable key in the callback URL.
 */
export class WebhookVerificationService {
  constructor(
    private readonly lookup: WebhookConnectionLookup,
    private readonly secrets: SecretBox,
  ) {}

  /** Returns the challenge to echo, or null to refuse. */
  async verifySubscription(webhookKey: string, params: { mode: string | null; verifyToken: string | null; challenge: string | null }): Promise<string | null> {
    if (params.mode !== "subscribe" || !params.verifyToken || !params.challenge) return null;
    if (params.challenge.length > 200 || !/^[A-Za-z0-9_-]+$/.test(params.challenge)) return null;
    const conn = await this.lookup.findByWebhookKey(webhookKey);
    if (!conn || conn.status === "DISCONNECTED") return null;
    let expected: string;
    try {
      expected = this.secrets.decrypt(conn.verifyTokenEnc, aad.verifyToken(webhookKey));
    } catch {
      return null;
    }
    return safeEqual(params.verifyToken, expected) ? params.challenge : null;
  }
}
