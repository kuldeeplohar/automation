import type { Actor } from "@/modules/auth/domain/actor";
import { ConflictError, NotFoundError, ValidationError } from "@/shared/errors";
import { parseInput } from "@/shared/validation/zod";
import type { Template } from "../domain/template";
import { parseTemplate, renderTemplate } from "../domain/template-syntax";
import type { TemplateRepository } from "../repositories/template.repository";
import { saveTemplateSchema, templateIdSchema } from "../schemas/template.schemas";

export class TemplateService {
  constructor(private readonly repo: TemplateRepository) {}

  /** Saves after checking the syntax; errors come back with line and column. */
  async save(actor: Actor, input: unknown): Promise<Template> {
    const data = parseInput(saveTemplateSchema, input);
    const parsed = parseTemplate(data.body);
    if (parsed.errors.length) {
      throw new ValidationError("The template has syntax errors.", { body: parsed.errors.map((e) => `Line ${e.line}, column ${e.column}: ${e.message}`) });
    }
    const known = new Set(parsed.variables.map((v) => v.name));
    const defaults = Object.fromEntries(Object.entries(data.defaults).filter(([k, v]) => known.has(k) && v.trim() !== ""));
    const record = { name: data.name, body: data.body, variables: parsed.variables, defaults };
    try {
      if (data.templateId) {
        const updated = await this.repo.update(actor.workspaceId, data.templateId, record);
        if (!updated) throw new NotFoundError("Template not found.");
        return updated;
      }
      return await this.repo.create(actor.workspaceId, record);
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: unknown }).code === 11000) {
        throw new ConflictError("A template with this name already exists.", { name: ["A template with this name already exists."] });
      }
      throw err;
    }
  }

  list(actor: Actor): Promise<Template[]> {
    return this.repo.list(actor.workspaceId);
  }

  async get(actor: Actor, rawId: unknown): Promise<Template> {
    const t = await this.repo.findById(actor.workspaceId, parseInput(templateIdSchema, rawId));
    if (!t) throw new NotFoundError("Template not found.");
    return t;
  }

  async delete(actor: Actor, rawId: unknown): Promise<void> {
    if (!(await this.repo.delete(actor.workspaceId, parseInput(templateIdSchema, rawId)))) throw new NotFoundError("Template not found.");
  }

  /** Renders with saved defaults under the given values; missing required values are field errors. */
  render(template: Pick<Template, "body" | "defaults">, values: Record<string, string>): string {
    const merged = { ...template.defaults, ...Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v === "string" && v.trim() !== "")) };
    const res = renderTemplate(template.body, merged);
    if (res.errors.length) throw new ValidationError("The template has syntax errors.");
    if (res.missing.length) throw new ValidationError("Fill in the required fields.", Object.fromEntries(res.missing.map((m) => [`variables.${m}`, ["This field is required."]])));
    return res.text;
  }
}
