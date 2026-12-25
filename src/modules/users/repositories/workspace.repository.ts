import type { TxOptions } from "@/shared/db/unit-of-work";
import type { BrandProfile, NewWorkspace, Workspace } from "../domain/workspace";

/**
 * Every read is scoped by owner: there is no unscoped lookup by id.
 */
export interface WorkspaceRepository {
  create(input: NewWorkspace, opts?: TxOptions): Promise<Workspace>;
  findForOwner(workspaceId: string, ownerId: string, opts?: TxOptions): Promise<Workspace | null>;
  listForOwner(ownerId: string, opts?: TxOptions): Promise<Workspace[]>;
  update(
    workspaceId: string,
    ownerId: string,
    patch: { name?: string; timezone?: string; brandProfile?: BrandProfile },
    opts?: TxOptions,
  ): Promise<Workspace | null>;
  deleteAllForOwner(ownerId: string, opts?: TxOptions): Promise<string[]>;
}

/** System access for notifications: the owner's email for a workspace id. */
export interface WorkspaceOwnerRepository {
  findOwnerEmail(workspaceId: string): Promise<string | null>;
}

/** System access for the worker: the owner of a workspace (to act on their behalf). */
export interface WorkspaceOwnerIdRepository {
  findOwnerId(workspaceId: string): Promise<string | null>;
}

/** Admin-only: plan assignment and owner lookup across workspaces. */
export interface AdminWorkspaceRepository {
  findByOwner(ownerId: string): Promise<{ id: string; planId: string; name: string } | null>;
  setPlan(workspaceId: string, planId: string): Promise<boolean>;
  countByPlan(): Promise<Record<string, number>>;
}
