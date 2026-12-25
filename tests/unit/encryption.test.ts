import { describe, expect, it } from "vitest";
import { DecryptionError, maskSecret, SecretBox } from "@/shared/crypto/encryption";

const k1 = Buffer.alloc(32, 7);
const k2 = Buffer.alloc(32, 9);

describe("SecretBox (AES-256-GCM)", () => {
  const box = new SecretBox({ activeVersion: 1, keys: new Map([[1, k1]]) });

  it("round-trips UTF-8 including Hindi and emoji", () => {
    const secret = "EAAB-टोकन-🔐-secret";
    expect(box.decrypt(box.encrypt(secret))).toBe(secret);
  });

  it("uses a fresh IV for every value", () => {
    const a = box.encrypt("same");
    const b = box.encrypt("same");
    expect(a).not.toBe(b);
    expect(a.split(":")[2]).not.toBe(b.split(":")[2]);
  });

  it("stores the key version in the payload", () => {
    expect(box.encrypt("x")).toMatch(/^enc:v1:/);
  });

  it("detects tampering", () => {
    const payload = box.encrypt("value");
    const parts = payload.split(":");
    const ct = Buffer.from(parts[4]!, "base64url");
    ct[0] = ct[0]! ^ 0xff;
    parts[4] = ct.toString("base64url");
    expect(() => box.decrypt(parts.join(":"))).toThrow(DecryptionError);
  });

  it("binds associated data", () => {
    const payload = box.encrypt("token", "metaConnection:abc:token");
    expect(box.decrypt(payload, "metaConnection:abc:token")).toBe("token");
    expect(() => box.decrypt(payload, "metaConnection:other:token")).toThrow(DecryptionError);
  });

  it("decrypts values from an older key after rotation and flags them for re-encryption", () => {
    const old = box.encrypt("rotate me");
    const rotated = new SecretBox({ activeVersion: 2, keys: new Map([[1, k1], [2, k2]]) });
    expect(rotated.decrypt(old)).toBe("rotate me");
    expect(rotated.needsReEncryption(old)).toBe(true);
    const fresh = rotated.encrypt("rotate me");
    expect(fresh).toMatch(/^enc:v2:/);
    expect(rotated.needsReEncryption(fresh)).toBe(false);
  });

  it("fails clearly for an unknown key version or bad format", () => {
    const v2only = new SecretBox({ activeVersion: 2, keys: new Map([[2, k2]]) });
    expect(() => v2only.decrypt(box.encrypt("x"))).toThrow(/v1 is not configured/);
    expect(() => box.decrypt("plain text")).toThrow(DecryptionError);
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => new SecretBox({ activeVersion: 1, keys: new Map([[1, Buffer.alloc(16)]]) })).toThrow();
  });
});

describe("maskSecret", () => {
  it("shows only the last four characters", () => {
    expect(maskSecret("abcdef123456")).toBe("••••3456");
    expect(maskSecret("abc")).toBe("••••");
  });
});
