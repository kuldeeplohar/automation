import type { Model } from "mongoose";
import { RateLimitModel } from "@/shared/rate-limit/rate-limit.model";
import { AuditLogModel } from "@/modules/audit/repositories/audit-log.model";
import { AuthTokenModel } from "@/modules/auth/repositories/auth-token.model";
import { SessionModel } from "@/modules/auth/repositories/session.model";
import { PlanModel } from "@/modules/plans/repositories/plan.model";
import { UsageCounterModel } from "@/modules/plans/repositories/usage-counter.model";
import { UserModel } from "@/modules/users/repositories/user.model";
import { WorkspaceModel } from "@/modules/users/repositories/workspace.model";
import { MetaConnectionModel } from "@/modules/connections/repositories/meta-connection.model";
import { SocialAccountModel } from "@/modules/connections/repositories/social-account.model";
import { NotificationModel } from "@/modules/notifications/repositories/notification.model";
import { MediaAssetModel } from "@/modules/media/repositories/media-asset.model";
import { PostModel, PostTargetModel } from "@/modules/posts/repositories/post.model";
import { JobModel } from "@/modules/jobs/repositories/job.model";
import { TemplateModel } from "@/modules/templates/repositories/template.model";
import { AiGenerationModel } from "@/modules/ai/repositories/ai-generation.model";
import { AutopilotModel } from "@/modules/ai/repositories/autopilot.model";
import { SettingsModel } from "@/modules/settings/repositories/settings.model";
import { ContactModel, ConversationModel, MessageModel } from "@/modules/inbox/repositories/inbox.model";
import { AutomationSettingsModel, RuleModel, RunModel } from "@/modules/automations/repositories/automation.model";
import { WebhookEventModel } from "@/modules/webhooks/repositories/webhook-event.model";
import { AnalyticsSnapshotModel } from "@/modules/analytics/repositories/analytics.model";
import { DeletionRequestModel } from "@/modules/webhooks/repositories/deletion-request.model";

/** Every Mongoose model, for index creation in `npm run db:migrate` and in tests. */
export const ALL_MODELS: Model<never>[] = [
  UserModel,
  SessionModel,
  AuthTokenModel,
  WorkspaceModel,
  PlanModel,
  UsageCounterModel,
  AuditLogModel,
  RateLimitModel,
  MetaConnectionModel,
  SocialAccountModel,
  NotificationModel,
  MediaAssetModel,
  PostModel,
  PostTargetModel,
  JobModel,
  TemplateModel,
  AiGenerationModel,
  AutopilotModel,
  SettingsModel,
  ContactModel,
  ConversationModel,
  MessageModel,
  RuleModel,
  RunModel,
  AutomationSettingsModel,
  WebhookEventModel,
  AnalyticsSnapshotModel,
  DeletionRequestModel,
] as unknown as Model<never>[];
