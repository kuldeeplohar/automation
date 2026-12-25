import { describe, expect, it } from "vitest";
import { parseTemplate, renderTemplate } from "@/modules/templates/domain/template-syntax";
import { nextSlot } from "@/modules/ai/domain/autopilot";

const SPEC = "Create a {{format}} for {{product}}.\nOffer: {{offer}}. Tone: {{tone|friendly}}. Language: {{language|Hinglish}}.\n{{#if price}}Mention the price: {{price}}.{{/if}}";

describe("template parser", () => {
  it("detects variables, required ones, defaults and conditions", () => {
    const { errors, variables } = parseTemplate(SPEC);
    expect(errors).toEqual([]);
    const byName = Object.fromEntries(variables.map((v) => [v.name, v]));
    expect(byName.format).toMatchObject({ required: true, defaultValue: null });
    expect(byName.product?.required).toBe(true);
    expect(byName.tone).toMatchObject({ required: false, defaultValue: "friendly" });
    expect(byName.language?.defaultValue).toBe("Hinglish");
    expect(byName.price).toMatchObject({ required: false, condition: true });
  });

  it("renders with defaults and if blocks", () => {
    const base = { format: "Reel", product: "masala chai", offer: "2 for 1" };
    expect(renderTemplate(SPEC, base).text).toBe("Create a Reel for masala chai.\nOffer: 2 for 1. Tone: friendly. Language: Hinglish.");
    expect(renderTemplate(SPEC, { ...base, price: "₹20", tone: "funny" }).text).toContain("Tone: funny. Language: Hinglish.\nMention the price: ₹20.");
  });

  it("supports else and nesting", () => {
    const t = "{{#if a}}A{{#if b}}+B{{else}}-B{{/if}}{{else}}none{{/if}}";
    expect(renderTemplate(t, { a: "1", b: "1" }).text).toBe("A+B");
    expect(renderTemplate(t, { a: "1" }).text).toBe("A-B");
    expect(renderTemplate(t, {}).text).toBe("none");
  });

  it("reports missing required values and unknown values", () => {
    const r = renderTemplate(SPEC, { product: "chai", extra: "x", offer: "  " });
    expect(r.missing.sort()).toEqual(["format", "offer"]);
    expect(r.unknown).toEqual(["extra"]);
  });

  it.each([
    ["Hello {{name", "never closed", 1, 7],
    ["a\n{{#if x}}y", "never closed with {{/if}}", 2, 1],
    ["x{{/if}}", "no matching", 1, 2],
    ["{{else}}", "outside an {{#if}}", 1, 1],
    ["{{9lives}}", "not a valid variable name", 1, 1],
    ["{{#each items}}{{/each}}", "Unknown block", 1, 1],
    ["{{ }}", "Empty", 1, 1],
    ["{{#if}}x{{/if}}", "needs a variable name", 1, 1],
    ["{{#if a}}1{{else}}2{{else}}3{{/if}}", "already has an {{else}}", 1, 20],
  ])("%j -> %s at line %i col %i", (source, message, line, column) => {
    const { errors } = parseTemplate(source);
    expect(errors[0]?.message).toContain(message);
    expect(errors[0]).toMatchObject({ line, column });
  });

  it("never evaluates code or reads object prototypes", () => {
    const r = renderTemplate("{{constructor}} {{__proto__|safe}} {{toString}}", {});
    expect(r.text).toBe("safe");
    expect(r.missing.sort()).toEqual(["constructor", "toString"]);
    expect(renderTemplate("{{x}}", { x: "${process.exit()} {{y}}" }).text).toBe("${process.exit()} {{y}}");
  });

  it("refuses very long templates", () => {
    expect(parseTemplate("x".repeat(10_001)).errors[0]?.message).toMatch(/at most/);
  });
});

describe("autopilot slots", () => {
  it("finds the next slot in the workspace time zone", () => {
    // Wednesday 23 Dec 2026, 12:00 IST. Days: Mon(0), Thu(3). Times 11:00 and 18:30 IST.
    const after = new Date("2026-12-23T06:30:00Z");
    expect(nextSlot(after, "Asia/Kolkata", [0, 3], ["18:30", "11:00"])?.toISOString()).toBe("2026-12-24T05:30:00.000Z");
    expect(nextSlot(new Date("2026-12-24T05:30:00Z"), "Asia/Kolkata", [0, 3], ["18:30", "11:00"])?.toISOString()).toBe("2026-12-24T13:00:00.000Z");
    expect(nextSlot(new Date("2026-12-24T13:00:00Z"), "Asia/Kolkata", [0, 3], ["11:00"])?.toISOString()).toBe("2026-12-28T05:30:00.000Z");
    expect(nextSlot(after, "Asia/Kolkata", [], ["11:00"])).toBeNull();
  });
});
