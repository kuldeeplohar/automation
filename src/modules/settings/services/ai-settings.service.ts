import type { AiClient } from "@/integrations/openai/openai.client";
import { AiProviderError } from "@/integrations/openai/openai.client";
import { assertAdmin, type Actor } from "@/modules/auth/domain/actor";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { AdminAiUsageRepository } from "@/modules/ai/repositories/ai-generation.repository";
import type { Clock } from "@/shared/clock";
import { maskSecret, type SecretBox } from "@/shared/crypto/encryption";
import { ConfigurationError } from "@/shared/errors";
import { parseInput } from "@/shared/validation/zod";
import { DEFAULT_AI_MODELS, type AiSettings } from "../domain/settings";
import type { SettingsRepository } from "../repositories/settings.repository";
import { aiSettingsSchema } from "../schemas/ai-settings.schemas";

const KEY = "ai";
const AAD = "settings:ai:openaiKey";

export interface ResolvedAiConfig {
  apiKey: string;
  textModel: string;
  bulkModel: string;
  imageModel: string;
  moderationModel: string;
}

/**
 * AI configuration. The OpenAI key comes from encrypted settings (preferred)
 * or the OPENAI_API_KEY env variable, and is only ever used on the server.
 */
export class AiSettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly secrets: SecretBox,
    private readonly audit: AuditService,
    private readonly envKey: string | undefined,
    private readonly clientFor: (apiKey: string) => AiClient,
    private readonly usage: AdminAiUsageRepository,
    private readonly clock: Clock,
  ) {}

  /** Admin spend overview: calls and tokens per model, no content. */
  async spend(actor: Actor, days = 30) {
    assertAdmin(actor);
    return this.usage.totals(new Date(this.clock.now().getTime() - days * 24 * 3600_000));
  }

  private async raw() {
    const doc = await this.repo.get(KEY);
    const v = doc?.value ?? {};
    const str = (k: string, d: string) => (typeof v[k] === "string" && (v[k] as string).trim() ? (v[k] as string) : d);
    return {
      textModel: str("textModel", DEFAULT_AI_MODELS.textModel),
      bulkModel: str("bulkModel", DEFAULT_AI_MODELS.bulkModel),
      imageModel: str("imageModel", DEFAULT_AI_MODELS.imageModel),
      moderationModel: str("moderationModel", DEFAULT_AI_MODELS.moderationModel),
      keyEnc: typeof v.keyEnc === "string" ? v.keyEnc : null,
      keyMask: typeof v.keyMask === "string" ? v.keyMask : null,
      updatedAt: doc?.updatedAt ?? null,
    };
  }

  /** Public view for the admin screen: never the key. */
  async view(actor: Actor): Promise<AiSettings> {
    assertAdmin(actor);
    const r = await this.raw();
    return {
      textModel: r.textModel,
      bulkModel: r.bulkModel,
      imageModel: r.imageModel,
      moderationModel: r.moderationModel,
      keyMask: r.keyEnc ? r.keyMask : this.envKey ? maskSecret(this.envKey) : null,
      keySource: r.keyEnc ? "settings" : this.envKey ? "env" : "none",
      updatedAt: r.updatedAt,
    };
  }

  async update(actor: Actor, input: unknown): Promise<AiSettings> {
    assertAdmin(actor);
    const data = parseInput(aiSettingsSchema, input);
    const r = await this.raw();
    let keyEnc = r.keyEnc;
    let keyMask = r.keyMask;
    if (data.apiKey === "CLEAR") {
      keyEnc = null;
      keyMask = null;
    } else if (data.apiKey) {
      keyEnc = this.secrets.encrypt(data.apiKey, AAD);
      keyMask = maskSecret(data.apiKey);
    }
    await this.repo.set(KEY, { textModel: data.textModel, bulkModel: data.bulkModel, imageModel: data.imageModel, moderationModel: data.moderationModel, keyEnc, keyMask }, actor.userId);
    await this.audit.record({ actorId: actor.userId, action: "admin.ai_settings_updated", target: { type: "settings", id: KEY }, ip: actor.ip, metadata: { keyChanged: !!data.apiKey } });
    return this.view(actor);
  }

  /** For AI services: models and the decrypted key. Throws if no key is configured. */
  async resolve(): Promise<ResolvedAiConfig> {
    const r = await this.raw();
    const apiKey = r.keyEnc ? this.secrets.decrypt(r.keyEnc, AAD) : this.envKey;
    if (!apiKey) throw new ConfigurationError("AI is not set up yet. An admin needs to add an OpenAI key.");
    return { apiKey, textModel: r.textModel, bulkModel: r.bulkModel, imageModel: r.imageModel, moderationModel: r.moderationModel };
  }

  async isConfigured(): Promise<boolean> {
    const r = await this.raw();
    return !!(r.keyEnc || this.envKey);
  }

  /** "Test key and models": checks the key and that each configured model is reachable. */
  async test(actor: Actor): Promise<{ ok: boolean; checks: Array<{ label: string; ok: boolean; detail: string }> }> {
    assertAdmin(actor);
    const checks: Array<{ label: string; ok: boolean; detail: string }> = [];
    let cfg: ResolvedAiConfig;
    try {
      cfg = await this.resolve();
    } catch (err) {
      return { ok: false, checks: [{ label: "OpenAI key", ok: false, detail: err instanceof Error ? err.message : "Not configured" }] };
    }
    const client = this.clientFor(cfg.apiKey);
    for (const [label, model] of [
      ["Text model", cfg.textModel],
      ["Bulk model", cfg.bulkModel],
      ["Image model", cfg.imageModel],
      ["Moderation model", cfg.moderationModel],
    ] as const) {
      try {
        const ok = await client.checkModel(model);
        checks.push({ label, ok, detail: ok ? `${model} is available.` : `${model} was not found or this key cannot use it.` });
      } catch (err) {
        checks.push({ label, ok: false, detail: err instanceof AiProviderError ? err.message : "Check failed." });
        if (err instanceof AiProviderError && err.status === 401) break;
      }
    }
    await this.audit.record({ actorId: actor.userId, action: "admin.ai_settings_tested", ip: actor.ip, metadata: { ok: checks.every((c) => c.ok) } });
    return { ok: checks.length > 0 && checks.every((c) => c.ok), checks };
  }
}
