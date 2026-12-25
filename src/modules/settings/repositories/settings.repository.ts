/** Global (not tenant) settings; writes are admin-only and go through AdminSettingsService. */
export interface SettingsRepository {
  get(key: string): Promise<{ value: Record<string, unknown>; updatedAt: Date } | null>;
  set(key: string, value: Record<string, unknown>, updatedBy: string | null): Promise<void>;
}
