import { hash, verify } from "@node-rs/argon2";

// `Algorithm` is an ambient const enum (unusable with isolatedModules): Argon2id = 2.
const ARGON2ID = 2;

/**
 * Argon2id with OWASP-recommended parameters (19 MiB, t=2, p=1).
 */
const OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(passwordHash: string, password: string): Promise<boolean>;
  /** Run a verification against a fixed hash so missing users take as long as real ones. */
  verifyDummy(password: string): Promise<void>;
}

let dummyHash: Promise<string> | undefined;

export const argon2PasswordHasher: PasswordHasher = {
  hash: (password) => hash(password, OPTIONS),
  async verify(passwordHash, password) {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  },
  async verifyDummy(password) {
    dummyHash ??= hash("dummy-password-for-timing-equalisation", OPTIONS);
    try {
      await verify(await dummyHash, password);
    } catch {
      /* ignore */
    }
  },
};
