/** Badge colour per post/target status (shared by server and client components). */
export const STATUS_TONE: Record<string, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  DRAFT: "neutral",
  PENDING_APPROVAL: "warning",
  SCHEDULED: "accent",
  PUBLISHING: "accent",
  PUBLISHED: "success",
  PARTIAL: "warning",
  FAILED: "danger",
  CANCELLED: "neutral",
  NEEDS_REVIEW: "warning",
};
