import type { TxOptions } from "@/shared/db/unit-of-work";
import type { AuthTokenPurpose } from "../domain/session";

export interface AuthTokenRepository {
  create(input: { userId: string; purpose: AuthTokenPurpose; tokenHash: string; expiresAt: Date }, opts?: TxOptions): Promise<void>;
  /** Atomically mark an unused, unexpired token as used. Returns its user id, or null. */
  consume(tokenHash: string, purpose: AuthTokenPurpose, now: Date, opts?: TxOptions): Promise<string | null>;
  invalidateForUser(userId: string, purpose: AuthTokenPurpose, now: Date, opts?: TxOptions): Promise<void>;
  deleteAllForUser(userId: string, opts?: TxOptions): Promise<void>;
}
