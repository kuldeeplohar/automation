import { describe, expect, it } from "vitest";
import en from "@messages/en.json";
import hinglish from "@messages/hinglish.json";
import { createTranslator } from "@/shared/i18n/messages";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) => (typeof v === "string" ? [`${prefix}${k}`] : keys(v as object, `${prefix}${k}.`)));
}

describe("translations", () => {
  it("Hinglish has exactly the same keys as English", () => {
    expect(keys(hinglish).sort()).toEqual(keys(en).sort());
  });

  it("interpolates variables", () => {
    expect(createTranslator("en")("dashboard.welcome", { name: "Ravi" })).toBe("Welcome, Ravi");
    expect(createTranslator("hinglish")("dashboard.welcome", { name: "Ravi" })).toBe("Namaste, Ravi");
  });
});
