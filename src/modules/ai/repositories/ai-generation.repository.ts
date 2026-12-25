import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AiGeneration } from "../domain/generation";

export type NewAiGeneration = Omit<AiGeneration, "id" | "createdAt">;

export interface AiGenerationRepository {
  record(input: NewAiGeneration): Promise<AiGeneration>;
  findById(workspaceId: string, id: string): Promise<AiGeneration | null>;
  listRecent(workspaceId: string, limit: number): Promise<AiGeneration[]>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}

/** Admin-only spend overview across workspaces (tokens and counts, no content). */
export interface AdminAiUsageRepository {
  totals(since: Date): Promise<Array<{ model: string; type: string; count: number; inputTokens: number; outputTokens: number }>>;
}
