/**
 * Working calendar of the planner. Plant rule (2026-11-09): machines run 24 h Monday–Saturday,
 * Sunday does not produce. Times are plant-local "wall clock" milliseconds (Date.UTC of the local
 * fields), so day math never meets a time zone. Pure: client-safe.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** "2026-11-09" → wall-clock ms at 00:00 of that day. */
export function dayStart(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Wall-clock ms → "2026-11-09". */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return dayOf(dayStart(day) + n * DAY);
}

/** Monday of the week `day` belongs to. */
export function weekOf(day: string): string {
  const dow = new Date(dayStart(day)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

/** The 7 days Monday → Sunday of the week that starts on `monday`. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function isWorkingDay(day: string): boolean {
  return new Date(dayStart(day)).getUTCDay() !== 0;
}

/** The first working instant at or after `ms` (a Sunday moves to Monday 00:00). */
export function nextWorking(ms: number): number {
  const day = dayOf(ms);
  return isWorkingDay(day) ? ms : dayStart(addDays(day, 1));
}

/** Instant at which `hours` of machine time started at `start` are done, skipping Sundays. */
export function addWorkingHours(start: number, hours: number): number {
  let t = nextWorking(start);
  let left = hours * HOUR;
  // a guard against absurd inputs (a rate of 0.001 pieces/h): never loop for more than 20 years
  for (let i = 0; left > 0 && i < 7300; i++) {
    const dayEnd = dayStart(dayOf(t)) + DAY;
    const step = Math.min(left, dayEnd - t);
    t += step;
    left -= step;
    if (left > 0) t = nextWorking(dayEnd);
  }
  return t;
}

/** Today in the plant, "2026-11-09". */
export function plantToday(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

export const HOUR_MS = HOUR;
export const DAY_MS = DAY;

/** Machine hours between `from` and `to` (Sundays do not count); 0 when `to` is not later. */
export function workingHoursBetween(from: number, to: number): number {
  let total = 0;
  for (let t = nextWorking(from); t < to;) {
    const dayEnd = dayStart(dayOf(t)) + DAY;
    total += Math.min(to, dayEnd) - t;
    t = nextWorking(dayEnd);
  }
  return total / HOUR;
}
