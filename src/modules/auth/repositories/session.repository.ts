import type { TxOptions } from "@/shared/db/unit-of-work";
import type { NewSession, Session } from "../domain/session";

/** Sessions belong to a user; every method is scoped by user id except token lookup. */
export interface SessionRepository {
  create(input: NewSession, opts?: TxOptions): Promise<Session>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<Session | null>;
  touch(sessionId: string, userId: string, at: Date): Promise<void>;
  listForUser(userId: string, now: Date): Promise<Session[]>;
  deleteForUser(sessionId: string, userId: string, opts?: TxOptions): Promise<boolean>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  deleteAllForUser(userId: string, exceptSessionId?: string, opts?: TxOptions): Promise<number>;
}
