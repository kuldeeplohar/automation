import type { TxOptions } from "@/shared/db/unit-of-work";
import type { Locale, NewUser, User, UserWithPassword } from "../domain/user";

/** A user is the identity itself, so these methods are scoped by user id, not workspace. */
export interface UserRepository {
  create(input: NewUser, opts?: TxOptions): Promise<User>;
  findById(userId: string, opts?: TxOptions): Promise<User | null>;
  findByEmail(email: string, opts?: TxOptions): Promise<User | null>;
  findByEmailWithPassword(email: string): Promise<UserWithPassword | null>;
  findByIdWithPassword(userId: string): Promise<UserWithPassword | null>;
  markEmailVerified(userId: string, at: Date, opts?: TxOptions): Promise<void>;
  updatePassword(userId: string, passwordHash: string, at: Date, opts?: TxOptions): Promise<void>;
  updateProfile(userId: string, patch: { name?: string; locale?: Locale }, opts?: TxOptions): Promise<User | null>;
  delete(userId: string, opts?: TxOptions): Promise<void>;
  countActiveAdmins(): Promise<number>;
}
