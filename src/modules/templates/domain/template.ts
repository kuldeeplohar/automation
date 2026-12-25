import type { TemplateVariable } from "./template-syntax";

export interface Template {
  id: string;
  workspaceId: string;
  name: string;
  body: string;
  variables: TemplateVariable[];
  /** Values pre-filled in the form (in addition to inline defaults). */
  defaults: Record<string, string>;
  createdAt: Date;
  updatedAt: Date;
}

/** Starter templates shown when a workspace has none yet. */
export const STARTER_TEMPLATES: Array<{ name: string; body: string }> = [
  {
    name: "Product offer",
    body: "Create a {{format|Instagram post}} for {{product}}.\nOffer: {{offer}}. Tone: {{tone|friendly}}. Language: {{language|Hinglish}}.\n{{#if price}}Mention the price: {{price}}.{{/if}}",
  },
  {
    name: "Festival greeting",
    body: "Write a warm {{festival}} greeting from {{business}}. Language: {{language|Hinglish}}.\n{{#if offer}}Add this offer at the end: {{offer}}.{{else}}Do not mention any offer.{{/if}}",
  },
  {
    name: "Customer tip",
    body: "Share one practical tip about {{topic}} for {{audience|our customers}}. Keep it short. Tone: {{tone|helpful}}.",
  },
];
