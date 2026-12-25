import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getEnv } from "../env";

/**
 * AES-256-GCM encryption for secrets at rest (Meta app secrets, tokens,
 * verify tokens, the OpenAI key).
 *
 * Format: `enc:v<keyVersion>:<iv b64url>:<authTag b64url>:<ciphertext b64url>`
 *
 * - A fresh random 96-bit IV for every value.
 * - The key version is stored with the value, so old values still decrypt
 *   after a new key becomes active (see README, "Key rotation").
 * - Optional associated data binds a ciphertext to its owner/field, so a value
 *   copied to another record does not decrypt.
 */

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const PREFIX = "enc";

export class DecryptionError extends Error {
  constructor(message = "Could not decrypt value") {
    super(message);
    this.name = "DecryptionError";
  }
}

export interface Keyring {
  activeVersion: number;
  keys: ReadonlyMap<number, Buffer>;
}

export function keyringFromEnv(): Keyring {
  const env = getEnv();
  const versions = [...env.ENCRYPTION_KEYS.keys()];
  return {
    keys: env.ENCRYPTION_KEYS,
    activeVersion: env.ENCRYPTION_ACTIVE_KEY_VERSION ?? Math.max(...versions),
  };
}

export class SecretBox {
  constructor(private readonly keyring: Keyring) {
    if (!keyring.keys.has(keyring.activeVersion)) {
      throw new Error("Active encryption key version is not in the keyring");
    }
    for (const [version, key] of keyring.keys) {
      if (key.length !== 32) throw new Error(`Encryption key v${version} must be 32 bytes`);
    }
  }

  encrypt(plaintext: string, associatedData?: string): string {
    const version = this.keyring.activeVersion;
    const key = this.keyring.keys.get(version)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    if (associatedData) cipher.setAAD(Buffer.from(associatedData, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [PREFIX, `v${version}`, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(":");
  }

  decrypt(payload: string, associatedData?: string): string {
    const parts = payload.split(":");
    if (parts.length !== 5 || parts[0] !== PREFIX || !/^v\d+$/.test(parts[1]!)) {
      throw new DecryptionError("Value is not in the expected encrypted format");
    }
    const version = Number(parts[1]!.slice(1));
    const key = this.keyring.keys.get(version);
    if (!key) throw new DecryptionError(`Encryption key v${version} is not configured`);
    const iv = Buffer.from(parts[2]!, "base64url");
    const tag = Buffer.from(parts[3]!, "base64url");
    const ciphertext = Buffer.from(parts[4]!, "base64url");
    if (iv.length !== IV_BYTES || tag.length !== 16) throw new DecryptionError();
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv);
      if (associatedData) decipher.setAAD(Buffer.from(associatedData, "utf8"));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    } catch {
      throw new DecryptionError();
    }
  }

  /** Version used to encrypt a stored value; for key-rotation re-encryption. */
  static keyVersionOf(payload: string): number | null {
    const match = /^enc:v(\d+):/.exec(payload);
    return match ? Number(match[1]) : null;
  }

  needsReEncryption(payload: string): boolean {
    return SecretBox.keyVersionOf(payload) !== this.keyring.activeVersion;
  }
}

/** Only the last 4 characters are ever shown after a secret is saved. */
export function maskSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

let defaultBox: SecretBox | undefined;
export function getSecretBox(): SecretBox {
  defaultBox ??= new SecretBox(keyringFromEnv());
  return defaultBox;
}
