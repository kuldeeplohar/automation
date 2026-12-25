import type { ConnectionStatusListener } from "@/modules/connections/services/health-check.service";
import type { Clock } from "@/shared/clock";
import type { NewJob } from "../domain/job";
import type { JobQueueRepository } from "../repositories/job.repository";

/** Enqueueing and connection-level pause/resume. */
export class JobService implements ConnectionStatusListener {
  constructor(private readonly repo: JobQueueRepository, private readonly clock: Clock) {}

  enqueue(job: NewJob) {
    return this.repo.enqueue(job);
  }

  cancelForPost(workspaceId: string, postId: string) {
    return this.repo.cancelForPost(workspaceId, postId);
  }

  async onConnectionPaused(_workspaceId: string, connectionId: string): Promise<void> {
    await this.repo.pauseForConnection(connectionId);
  }

  async onConnectionResumed(_workspaceId: string, connectionId: string): Promise<void> {
    await this.repo.resumeForConnection(connectionId, this.clock.now());
  }
}
