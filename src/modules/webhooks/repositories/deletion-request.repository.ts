export interface DeletionRequestRepository {
  create(input: { code: string; workspaceId: string; userIdHash: string; deletedContacts: number; completedAt: Date }): Promise<void>;
  findByCode(code: string): Promise<{ code: string; completedAt: Date } | null>;
}
