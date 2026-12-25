import { SettingsModel, type SettingsDoc } from "./settings.model";
import type { SettingsRepository } from "./settings.repository";

export class MongoSettingsRepository implements SettingsRepository {
  async get(key: string) {
    const d = await SettingsModel.findById(key).lean<SettingsDoc>();
    return d ? { value: d.value ?? {}, updatedAt: d.updatedAt } : null;
  }

  async set(key: string, value: Record<string, unknown>, updatedBy: string | null): Promise<void> {
    await SettingsModel.updateOne({ _id: key }, { $set: { value, updatedBy } }, { upsert: true });
  }
}
