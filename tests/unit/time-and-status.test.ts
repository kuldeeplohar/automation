import { describe, expect, it } from "vitest";
import { backoffMs } from "@/modules/jobs/domain/job";
import { rollUpStatus } from "@/modules/posts/domain/post";
import { dayKey, localToUtc, utcToLocalInput } from "@/shared/time";

describe("time zones", () => {
  it("converts Asia/Kolkata local time to UTC and back", () => {
    const utc = localToUtc("2026-12-24T10:30", "Asia/Kolkata");
    expect(utc?.toISOString()).toBe("2026-12-24T05:00:00.000Z");
    expect(utcToLocalInput(utc!, "Asia/Kolkata")).toBe("2026-12-24T10:30");
    expect(dayKey(new Date("2026-12-23T19:00:00Z"), "Asia/Kolkata")).toBe("2026-12-24");
  });
  it("handles daylight saving time and rejects non-existent local times", () => {
    expect(localToUtc("2026-07-01T09:00", "America/New_York")?.toISOString()).toBe("2026-07-01T13:00:00.000Z");
    expect(localToUtc("2026-01-15T09:00", "America/New_York")?.toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(localToUtc("2026-03-08T02:30", "America/New_York")).toBeNull();
  });
  it("rejects malformed input", () => {
    expect(localToUtc("24/12/2026 10:30", "Asia/Kolkata")).toBeNull();
    expect(localToUtc("2026-13-01T10:00", "Asia/Kolkata")).toBeNull();
  });
});

describe("job backoff", () => {
  it("grows exponentially with jitter and is capped", () => {
    expect(backoffMs(1, () => 0.5)).toBe(30_000);
    expect(backoffMs(2, () => 0.5)).toBe(60_000);
    expect(backoffMs(3, () => 0)).toBe(96_000);
    expect(backoffMs(3, () => 1)).toBe(144_000);
    expect(backoffMs(20, () => 0.5)).toBe(3_600_000);
  });
});

describe("post status roll-up", () => {
  const s = (...statuses: string[]) => statuses.map((status) => ({ status })) as Parameters<typeof rollUpStatus>[0];
  it("one failed target does not fail the others", () => {
    expect(rollUpStatus(s("PUBLISHED", "PUBLISHED"))).toBe("PUBLISHED");
    expect(rollUpStatus(s("PUBLISHED", "FAILED"))).toBe("PARTIAL");
    expect(rollUpStatus(s("FAILED", "FAILED"))).toBe("FAILED");
    expect(rollUpStatus(s("PUBLISHED", "PUBLISHING"))).toBe("PUBLISHING");
    expect(rollUpStatus(s("PUBLISHED", "NEEDS_REVIEW"))).toBe("PARTIAL");
    expect(rollUpStatus(s("CANCELLED"))).toBe("CANCELLED");
  });
});
