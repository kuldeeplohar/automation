import type { Actor } from "@/modules/auth/domain/actor";
import { NotFoundError, ValidationError } from "@/shared/errors";
import { isValidTimeZone } from "@/shared/time";
import { parseInput } from "@/shared/validation/zod";
import { brandProfileSchema, workspaceSettingsSchema } from "../schemas/brand.schemas";
import type { Workspace } from "../domain/workspace";
import type { WorkspaceRepository } from "../repositories/workspace.repository";

export class WorkspaceService {
  constructor(private readonly workspaces: WorkspaceRepository) {}

  /** The workspace a user acts on. Version 1 has one workspace per user. */
  async primaryForUser(userId: string): Promise<Workspace> {
    const [first] = await this.workspaces.listForOwner(userId);
    if (!first) throw new NotFoundError("Your workspace could not be found. Contact support.");
    return first;
  }

  async getForOwner(workspaceId: string, ownerId: string): Promise<Workspace> {
    const workspace = await this.workspaces.findForOwner(workspaceId, ownerId);
    if (!workspace) throw new NotFoundError();
    return workspace;
  }

  async updateBrandProfile(actor: Actor, input: unknown, logoExists: (id: string) => Promise<boolean>): Promise<Workspace> {
    const data = parseInput(brandProfileSchema, input);
    if (data.logoMediaId && !(await logoExists(data.logoMediaId))) throw new ValidationError("The logo image was not found.", { logoMediaId: ["The logo image was not found."] });
    const updated = await this.workspaces.update(actor.workspaceId, actor.userId, { brandProfile: data });
    if (!updated) throw new NotFoundError();
    return updated;
  }

  async updateSettings(actor: Actor, input: unknown): Promise<Workspace> {
    const data = parseInput(workspaceSettingsSchema, input);
    if (!isValidTimeZone(data.timezone)) throw new ValidationError("Unknown time zone.", { timezone: ["Choose a valid time zone."] });
    const updated = await this.workspaces.update(actor.workspaceId, actor.userId, data);
    if (!updated) throw new NotFoundError();
    return updated;
  }
}
