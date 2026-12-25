import type { PostFormat } from "@/modules/media/domain/media-rules";
import { localToUtc } from "@/shared/time";
import type { AiLanguage } from "./generation";

export interface AutopilotConfig {
  workspaceId: string;
  enabled: boolean;
  paused: boolean;
  topics: string[];
  /** 0 = Monday … 6 = Sunday, in the workspace time zone. */
  days: number[];
  /** "HH:MM" in the workspace time zone. */
  times: string[];
  targets: Array<{ socialAccountId: string; format: PostFormat }>;
  /** Default: every post waits for approval. Automatic publishing is a separate opt-in. */
  mode: "REQUIRE_APPROVAL" | "AUTO_PUBLISH";
  dailyCap: number;
  language: AiLanguage | null;
  topicCursor: number;
  nextSlotAt: Date | null;
  lastRunAt: Date | null;
  lastError: string | null;
  updatedAt: Date | null;
}

export function defaultAutopilot(workspaceId: string): AutopilotConfig {
  return {
    workspaceId,
    enabled: false,
    paused: false,
    topics: [],
    days: [0, 2, 4],
    times: ["11:00"],
    targets: [],
    mode: "REQUIRE_APPROVAL",
    dailyCap: 1,
    language: null,
    topicCursor: 0,
    nextSlotAt: null,
    lastRunAt: null,
    lastError: null,
    updatedAt: null,
  };
}

const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Next posting slot strictly after `after`, or null if no days/times are set. */
export function nextSlot(after: Date, timeZone: string, days: number[], times: string[]): Date | null {
  if (!days.length || !times.length) return null;
  const sortedTimes = [...times].sort();
  const startKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(after);
  for (let i = 0; i < 15; i++) {
    const key = addDays(startKey, i);
    const weekday = (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7;
    if (!days.includes(weekday)) continue;
    for (const t of sortedTimes) {
      const at = localToUtc(`${key}T${t}`, timeZone);
      if (at && at.getTime() > after.getTime()) return at;
    }
  }
  return null;
}
