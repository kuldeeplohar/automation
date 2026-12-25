/**
 * Cursor pagination. A cursor encodes the sort value and the id of the last
 * item, so pages stay stable while new items are inserted.
 */

export interface PageRequest {
  limit?: number;
  cursor?: string | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface DecodedCursor {
  /** ISO date string or number of the sort field. */
  v: string | number;
  id: string;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function clampLimit(limit?: number): number {
  if (!limit || !Number.isFinite(limit)) return DEFAULT_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_PAGE_SIZE);
}

export function encodeCursor(cursor: DecodedCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null | undefined): DecodedCursor | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      parsed &&
      typeof parsed === "object" &&
      "v" in parsed &&
      "id" in parsed &&
      (typeof parsed.v === "string" || typeof parsed.v === "number") &&
      typeof parsed.id === "string" &&
      /^[a-f\d]{24}$/i.test(parsed.id)
    ) {
      return { v: parsed.v, id: parsed.id };
    }
  } catch {
    /* fall through */
  }
  return null;
}

/** Build a page from `limit + 1` fetched rows. */
export function toPage<T>(rows: T[], limit: number, cursorOf: (item: T) => DecodedCursor): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);
  return { items, nextCursor: hasMore && last ? encodeCursor(cursorOf(last)) : null };
}
