/**
 * "Now" on the planner's wall clock (see calendar.ts): the plant-local date and time of an instant,
 * as Date.UTC of its local fields, so it lines up with the orders' start/end. The time zone comes
 * from the server (PLANT_TIME_ZONE); daylight saving is whatever Intl says for that zone, never
 * assumed. Pure: client-safe.
 */
import { DAY_MS } from "./calendar";

/** Wall-clock ms of `now` in `timeZone` (seconds and milliseconds dropped: the line moves by minute). */
export function plantWallClock(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const n = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  // some engines still write midnight as "24" with h23: it is 0 of the same day
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour") % 24, n("minute"));
}

/**
 * Where `wallNow` falls in the week that starts at `weekStart` (wall-clock ms of its Monday 00:00),
 * as a fraction 0 ≤ x < 1 of the 7 days; null when it is outside that week (the line is hidden).
 */
export function weekFraction(wallNow: number, weekStart: number): number | null {
  const x = (wallNow - weekStart) / (7 * DAY_MS);
  return Number.isFinite(x) && x >= 0 && x < 1 ? x : null;
}

/** "14:05" of a wall-clock instant. */
export function fmtClock(wall: number): string {
  return new Date(wall).toISOString().slice(11, 16);
}
