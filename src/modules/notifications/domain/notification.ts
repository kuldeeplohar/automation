export const NOTIFICATION_TYPES = ["CONNECTION_NEEDS_RECONNECT", "CONNECTION_RESTORED", "PUBLISH_FAILED", "PUBLISH_NEEDS_REVIEW", "SYSTEM"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface Notification {
  id: string;
  workspaceId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export type NewNotification = Omit<Notification, "id" | "readAt" | "createdAt">;
