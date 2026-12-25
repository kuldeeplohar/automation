import { FEATURE_DEFINITIONS, type CapabilityState, type Feature } from "./features";

export interface CapabilityRecord {
  state: CapabilityState;
  /** Plain-language reason, shown in the UI. */
  reason: string;
  checkedAt: Date;
  /** User declared Meta approved Advanced Access (still needs a live test). */
  advancedAccessDeclaredAt?: Date | null;
  /** When a live test passed. */
  verifiedAt?: Date | null;
  /** A live test is running: the next real event after this time unlocks the feature. */
  liveTestStartedAt?: Date | null;
}

export type CapabilityMap = Partial<Record<Feature, CapabilityRecord>>;

export interface CapabilityInputs {
  grantedScopes: readonly string[];
  /** Page tasks of the System User on the Page (or the linked Page for Instagram). */
  pageTasks: readonly string[];
  previous?: CapabilityRecord;
  now: Date;
}

/**
 * Computes the state of one feature for one account. A granted scope never
 * proves a feature works; features that Meta gates behind access levels or
 * that depend on who messages you stay locked until a real test passes.
 */
export function evaluateCapability(feature: Feature, input: CapabilityInputs): CapabilityRecord {
  const def = FEATURE_DEFINITIONS[feature];
  const prev = input.previous;
  const base = { checkedAt: input.now, advancedAccessDeclaredAt: prev?.advancedAccessDeclaredAt ?? null, verifiedAt: prev?.verifiedAt ?? null, liveTestStartedAt: prev?.liveTestStartedAt ?? null };

  const missingScopes = def.scopes.filter((s) => !input.grantedScopes.includes(s));
  if (missingScopes.length) {
    return { ...base, state: "MISSING_SCOPE", reason: `The token is missing: ${missingScopes.join(", ")}. Generate a new System User token with these scopes.`, verifiedAt: null };
  }
  const missingTasks = def.pageTasks.filter((t) => !input.pageTasks.includes(t) && !input.pageTasks.includes("MANAGE"));
  if (missingTasks.length) {
    return {
      ...base,
      state: "BLOCKED",
      reason: `The System User needs these tasks on the Page: ${missingTasks.join(", ")}. Change its Page access in Business Settings.`,
      verifiedAt: null,
    };
  }
  if (def.initialState === "NEEDS_ADVANCED_ACCESS" && !base.advancedAccessDeclaredAt) {
    return { ...base, state: "NEEDS_ADVANCED_ACCESS", reason: def.unlockHint ?? "Needs Advanced Access from Meta App Review." };
  }
  if (def.initialState === "AVAILABLE") return { ...base, state: "AVAILABLE", reason: "Ready." };
  if (base.verifiedAt) return { ...base, state: "AVAILABLE", reason: "Live test passed." };
  return { ...base, state: "UNVERIFIED", reason: def.unlockHint ?? "Unlocks after a live test passes." };
}

export function markVerified(record: CapabilityRecord, now: Date): CapabilityRecord {
  if (record.state === "MISSING_SCOPE" || record.state === "BLOCKED" || record.state === "NEEDS_ADVANCED_ACCESS") return record;
  return { ...record, state: "AVAILABLE", reason: "Live test passed.", verifiedAt: now, checkedAt: now, liveTestStartedAt: null };
}

export function markTestFailed(record: CapabilityRecord, now: Date, reason: string, permanent: boolean): CapabilityRecord {
  return { ...record, state: permanent ? "BLOCKED" : record.state === "AVAILABLE" ? "UNVERIFIED" : record.state, reason, verifiedAt: null, checkedAt: now };
}

export function isAvailable(map: CapabilityMap | undefined, feature: Feature): boolean {
  return map?.[feature]?.state === "AVAILABLE";
}
