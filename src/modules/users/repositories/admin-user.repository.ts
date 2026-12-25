import type { Page, PageRequest } from "@/shared/pagination";
import type { Role, User, UserStatus } from "../domain/user";

/** Cross-tenant access for admin screens only. Never wired into user-facing services. */
export interface AdminUserRepository {
  list(filter: { search?: string; status?: UserStatus; role?: Role }, page: PageRequest): Promise<Page<User>>;
  countByStatus(): Promise<Record<UserStatus, number>>;
  countCreatedSince(since: Date): Promise<number>;
  setStatus(userId: string, status: UserStatus): Promise<User | null>;
  countAdmins(): Promise<number>;
}
