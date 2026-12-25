import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Page, PageRequest } from "@/shared/pagination";
import type { NewNotification, Notification } from "../domain/notification";

export interface NotificationRepository {
  create(input: NewNotification, opts?: TxOptions): Promise<Notification>;
  listForWorkspace(workspaceId: string, page: PageRequest): Promise<Page<Notification>>;
  countUnread(workspaceId: string): Promise<number>;
  markRead(workspaceId: string, ids: string[] | "all", at: Date): Promise<void>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
