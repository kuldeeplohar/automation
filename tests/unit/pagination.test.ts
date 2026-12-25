import { describe, expect, it } from "vitest";
import { clampLimit, decodeCursor, encodeCursor, toPage } from "@/shared/pagination";

describe("cursor pagination", () => {
  it("round-trips a cursor", () => {
    const c = { v: "2026-12-23T00:00:00.000Z", id: "0123456789abcdef01234567" };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });

  it("rejects tampered or malformed cursors", () => {
    expect(decodeCursor("not-base64-json")).toBeNull();
    expect(decodeCursor(Buffer.from(JSON.stringify({ v: 1, id: { $gt: "" } })).toString("base64url"))).toBeNull();
    expect(decodeCursor(null)).toBeNull();
  });

  it("clamps limits", () => {
    expect(clampLimit()).toBe(25);
    expect(clampLimit(0)).toBe(25);
    expect(clampLimit(1000)).toBe(100);
    expect(clampLimit(-5)).toBe(1);
  });

  it("builds a page from limit+1 rows", () => {
    const rows = [1, 2, 3].map((n) => ({ n, id: `${n}`.padStart(24, "0") }));
    const page = toPage(rows, 2, (r) => ({ v: r.n, id: r.id }));
    expect(page.items).toHaveLength(2);
    expect(decodeCursor(page.nextCursor)).toEqual({ v: 2, id: rows[1]!.id });
    expect(toPage(rows, 3, (r) => ({ v: r.n, id: r.id })).nextCursor).toBeNull();
  });
});
