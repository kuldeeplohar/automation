import { describe, expect, it } from "vitest";
import { REDACTED, redact, redactString } from "@/shared/logger";

const at = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((acc, k) => (acc as Record<string, unknown>)[k], o);

describe("log redaction", () => {
  it("redacts sensitive keys at any depth, case-insensitively", () => {
    const out = redact({
      user: { email: "a@b.c", passwordHash: "argon", nested: { AccessToken: "EAAxyz", appSecret: "s" } },
      headers: { cookie: "session=abc", Authorization: "Bearer x" },
      message: { body: "private customer text", text: "also private" },
    });
    expect(at(out, "user.email")).toBe("a@b.c");
    expect(at(out, "user.passwordHash")).toBe(REDACTED);
    expect(at(out, "user.nested.AccessToken")).toBe(REDACTED);
    expect(at(out, "user.nested.appSecret")).toBe(REDACTED);
    expect(at(out, "headers.cookie")).toBe(REDACTED);
    expect(at(out, "headers.Authorization")).toBe(REDACTED);
    expect(at(out, "message.body")).toBe(REDACTED);
    expect(at(out, "message.text")).toBe(REDACTED);
  });

  it("redacts token-shaped strings inside free text and URLs", () => {
    const meta = `EAA${"a".repeat(40)}`;
    const line = `GET https://graph.facebook.com/v26.0/me?access_token=${meta}&appsecret_proof=abc123 failed with sk-${"b".repeat(30)}`;
    const out = redactString(line);
    expect(out).not.toContain(meta);
    expect(out).not.toContain("abc123");
    expect(out).not.toContain("b".repeat(30));
    expect(out).toContain("access_token=[REDACTED]");
  });

  it("redacts our own ciphertext and handles errors and cycles", () => {
    const err = new Error("cannot decrypt enc:v1:aaa:bbb:ccc");
    const obj: Record<string, unknown> = { err };
    obj.self = obj;
    const out = redact(obj);
    expect(at(out, "err.message")).not.toContain("enc:v1:aaa");
    expect(at(out, "self")).toBe("[Circular]");
  });
});
