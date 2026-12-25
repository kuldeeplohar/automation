import type { Mailer } from "@/integrations/mail/mailer";
import { logger } from "@/shared/logger";
import type { Page, PageRequest } from "@/shared/pagination";
import type { Clock } from "@/shared/clock";
import type { NewNotification, Notification } from "../domain/notification";
import type { NotificationRepository } from "../repositories/notification.repository";

export interface WorkspaceOwnerLookup {
  /** Email of the workspace owner, for important notices. */
  ownerEmail(workspaceId: string): Promise<string | null>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly mailer: Mailer,
    private readonly owners: WorkspaceOwnerLookup,
    private readonly clock: Clock,
    private readonly config: { appUrl: string; appName: string },
  ) {}

  /** Creates an in-app notification; `email: true` also emails the workspace owner. */
  async notify(input: NewNotification, options: { email?: boolean } = {}): Promise<Notification> {
    const created = await this.repo.create(input);
    if (options.email) {
      try {
        const to = await this.owners.ownerEmail(input.workspaceId);
        if (to) {
          const url = input.link ? `${this.config.appUrl}${input.link}` : this.config.appUrl;
          await this.mailer.send({
            to,
            subject: `${this.config.appName}: ${input.title}`,
            text: `${input.body}\n\n${url}`,
            html: `<p>${escapeHtml(input.body)}</p><p><a href="${escapeHtml(url)}">Open ${escapeHtml(this.config.appName)}</a></p>`,
          });
        }
      } catch (err) {
        logger.error({ err, type: input.type }, "Failed to email notification");
      }
    }
    return created;
  }

  list(workspaceId: string, page: PageRequest): Promise<Page<Notification>> {
    return this.repo.listForWorkspace(workspaceId, page);
  }

  countUnread(workspaceId: string): Promise<number> {
    return this.repo.countUnread(workspaceId);
  }

  markRead(workspaceId: string, ids: string[] | "all"): Promise<void> {
    return this.repo.markRead(workspaceId, ids, this.clock.now());
  }
}
