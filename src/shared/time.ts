/**
 * Time zone helpers without a date library. Times are stored in UTC and shown
 * in the workspace time zone (default Asia/Kolkata).
 */

function partsIn(date: Date, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const out: Record<string, number> = {};
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Offset of the zone from UTC at an instant, in milliseconds. */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

/** "2026-12-24T10:30" in `timeZone` -> UTC Date. Returns null for malformed input. */
export function localToUtc(local: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  if (mo! < 1 || mo! > 12 || d! < 1 || d! > 31 || h! > 23 || mi! > 59) return null;
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!, s ?? 0);
  // Two passes handle DST transitions.
  let utc = guess - zoneOffsetMs(new Date(guess), timeZone);
  utc = guess - zoneOffsetMs(new Date(utc), timeZone);
  const back = partsIn(new Date(utc), timeZone);
  if (back.day !== d || back.hour !== h || back.minute !== mi) return null; // non-existent local time
  return new Date(utc);
}

/** UTC Date -> "YYYY-MM-DDTHH:mm" in `timeZone` (for datetime-local inputs). */
export function utcToLocalInput(date: Date, timeZone: string): string {
  const p = partsIn(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month!)}-${pad(p.day!)}T${pad(p.hour!)}:${pad(p.minute!)}`;
}

/** Calendar day key "YYYY-MM-DD" in the zone. */
export function dayKey(date: Date, timeZone: string): string {
  return utcToLocalInput(date, timeZone).slice(0, 10);
}
