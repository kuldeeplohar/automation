import { describe, expect, it } from "vitest";
import { PASSWORD_MAX, PASSWORD_MIN, signUpSchema } from "@/modules/auth/schemas/auth.schemas";
import { clientIp } from "@/shared/http/request-meta";

const valid = { name: "Asha", email: "Asha@Example.com ", password: "a".repeat(PASSWORD_MIN), acceptTerms: true as const };

describe("signUpSchema", () => {
  it("normalises email", () => {
    expect(signUpSchema.parse(valid).email).toBe("asha@example.com");
  });

  it("rejects a role field", () => {
    const res = signUpSchema.safeParse({ ...valid, role: "ADMIN" });
    expect(res.success).toBe(false);
  });

  it.each([
    [PASSWORD_MIN - 1, false],
    [PASSWORD_MIN, true],
    [PASSWORD_MAX, true],
    [PASSWORD_MAX + 1, false],
  ])("password length %i -> valid=%s", (length, ok) => {
    expect(signUpSchema.safeParse({ ...valid, password: "p".repeat(length) }).success).toBe(ok);
  });

  it("requires accepting the terms", () => {
    expect(signUpSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
  });
});

describe("clientIp", () => {
  const h = (v: Record<string, string>) => ({ get: (n: string) => v[n] ?? null });
  it("ignores X-Forwarded-For unless proxies are trusted", () => {
    expect(clientIp(h({ "x-forwarded-for": "1.2.3.4" }), 0)).toBe("unknown");
  });
  it("takes the address added by the trusted proxy, not a spoofed one", () => {
    expect(clientIp(h({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" }), 1)).toBe("1.2.3.4");
  });
});
