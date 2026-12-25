import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Template } from "../domain/template";

export type TemplateInput = Pick<Template, "name" | "body" | "variables" | "defaults">;

export interface TemplateRepository {
  create(workspaceId: string, input: TemplateInput): Promise<Template>;
  update(workspaceId: string, templateId: string, input: TemplateInput): Promise<Template | null>;
  findById(workspaceId: string, templateId: string): Promise<Template | null>;
  list(workspaceId: string): Promise<Template[]>;
  delete(workspaceId: string, templateId: string): Promise<boolean>;
  deleteForWorkspace(workspaceId: string, opts?: TxOptions): Promise<void>;
}
