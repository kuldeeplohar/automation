import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AutopilotConfig } from "../domain/autopilot";

export type AutopilotPatch = Partial<Omit<AutopilotConfig, "workspaceId" | "updatedAt">>;

export interface AutopilotRepository {
  get(workspaceId: string): Promise<AutopilotConfig | null>;
  upsert(workspaceId: string, patch: AutopilotPatch): Promise<AutopilotConfig>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}

/** Worker access: claims due workspaces one at a time with a lease. */
export interface AutopilotSchedulerRepository {
  claimDue(before: Date, leaseUntil: Date): Promise<AutopilotConfig | null>;
  release(workspaceId: string, patch: AutopilotPatch): Promise<void>;
}
