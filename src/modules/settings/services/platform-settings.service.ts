import { z } from "zod";
import { assertAdmin, type Actor } from "@/modules/auth/domain/actor";
import type { AuditService } from "@/modules/audit/services/audit.service";
import type { Clock } from "@/shared/clock";
import { FeatureLockedError } from "@/shared/errors";
import { parseInput } from "@/shared/validation/zod";
import { DEFAULT_FLAGS, FEATURE_FLAGS, type Announcement, type FeatureFlag, type FeatureFlags } from "../domain/flags";
import type { SettingsRepository } from "../repositories/settings.repository";

const flagsSchema = z.strictObject(Object.fromEntries(FEATURE_FLAGS.map((f) => [f, z.boolean()])) as Record<FeatureFlag, z.ZodBoolean>);
const announcementSchema = z.strictObject({
  title: z.string().trim().max(120),
  body: z.string().trim().max(1000),
  tone: z.enum(["info", "warning"]),
  active: z.boolean(),
  expiresAt: z.iso.datetime().nullable(),
});

const LABEL: Record<FeatureFlag, string> = { publishing: "Publishing", aiStudio: "AI features", autopilot: "Autopilot", automations: "Automations" };

/** Global feature flags and the announcement banner (admin-managed). */
export class PlatformSettingsService {
  private cache: { flags: FeatureFlags; at: number } | null = null;

  constructor(private readonly repo: SettingsRepository, private readonly audit: AuditService, private readonly clock: Clock) {}

  async flags(): Promise<FeatureFlags> {
    if (this.cache && this.clock.now().getTime() - this.cache.at < 15_000) return this.cache.flags;
    const doc = await this.repo.get("flags");
    const flags = { ...DEFAULT_FLAGS, ...(doc?.value as Partial<FeatureFlags> | undefined) };
    this.cache = { flags, at: this.clock.now().getTime() };
    return flags;
  }

  async isEnabled(flag: FeatureFlag): Promise<boolean> {
    return (await this.flags())[flag];
  }

  /** Throws when an admin turned the feature off for everyone. */
  async assertEnabled(flag: FeatureFlag): Promise<void> {
    if (!(await this.isEnabled(flag))) throw new FeatureLockedError(`${LABEL[flag]} are temporarily turned off by the administrator.`);
  }

  async setFlags(actor: Actor, input: unknown): Promise<FeatureFlags> {
    assertAdmin(actor);
    const data = parseInput(flagsSchema, input);
    await this.repo.set("flags", data, actor.userId);
    this.cache = null;
    await this.audit.record({ actorId: actor.userId, action: "admin.flags_updated", ip: actor.ip, metadata: data });
    return this.flags();
  }

  async announcement(): Promise<Announcement | null> {
    const doc = await this.repo.get("announcement");
    const a = doc?.value as Announcement | undefined;
    if (!a || !a.active || !a.title) return null;
    if (a.expiresAt && new Date(a.expiresAt) < this.clock.now()) return null;
    return a;
  }

  async adminAnnouncement(actor: Actor): Promise<Announcement | null> {
    assertAdmin(actor);
    return ((await this.repo.get("announcement"))?.value as Announcement | undefined) ?? null;
  }

  async setAnnouncement(actor: Actor, input: unknown): Promise<void> {
    assertAdmin(actor);
    const data = parseInput(announcementSchema, input);
    await this.repo.set("announcement", data, actor.userId);
    await this.audit.record({ actorId: actor.userId, action: "admin.announcement_updated", ip: actor.ip, metadata: { active: data.active } });
  }
}
