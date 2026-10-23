/**
 * Shot counts by shift, computed exactly like the die cast monitoring screen's detail panel
 * (Scripts/Overview/overviewDetail.js + Scripts/Common/shifts.js, 2026-10-22). Pure: client-safe.
 *
 * The hourly arrays are indexed by "hours ago": [0] = current hour. The shifts are the ones the
 * screen is configured with (GetShifts('23:00,7:00;7:00,15:00;15:00,23:00') in its page); if the
 * plant changes them there, change them here too.
 */
export type Shift = { start: number; end: number }; // whole hours, 0–23

export const SHIFTS: Shift[] = [
  { start: 23, end: 7 },
  { start: 7, end: 15 },
  { start: 15, end: 23 },
];

/** Index of the shift running at `hour` (same test as the screen's CurrentShiftIndex). */
export function currentShiftIndex(hour: number, shifts: Shift[] = SHIFTS): number {
  const i = shifts.findIndex((s) =>
    s.end < s.start ? hour >= s.start || hour < s.end : hour >= s.start && hour < s.end,
  );
  return i < 0 ? 0 : i;
}

/** Hours elapsed from `startHour` to `hour`, i.e. its index in an "hours ago" array. */
function hoursAgo(hour: number, startHour: number): number {
  return (((hour - startHour) % 24) + 24) % 24;
}

export type ShiftCount = { shift: Shift; good: number; scrap: number; total: number };

/** Last and current shift totals from the hourly history. */
export function shiftCounts(
  hourlyShots: number[],
  hourlyScrap: number[],
  hour: number,
  shifts: Shift[] = SHIFTS,
): { last: ShiftCount; current: ShiftCount } {
  const cur = currentShiftIndex(hour, shifts);
  const prev = (cur - 1 + shifts.length) % shifts.length;
  const curStart = hoursAgo(hour, shifts[cur].start);
  const prevStart = hoursAgo(hour, shifts[prev].start);

  const sum = (from: number, toExclusive: number) => {
    let total = 0;
    let scrap = 0;
    for (let i = from; i > toExclusive; i--) {
      total += hourlyShots[i] ?? 0;
      scrap += hourlyScrap[i] ?? 0;
    }
    return { total, scrap, good: total - scrap };
  };
  return {
    last: { shift: shifts[prev], ...sum(prevStart, curStart) },
    current: { shift: shifts[cur], ...sum(curStart, -1) },
  };
}

/** "11:00pm - 7:00am", as the screen labels a shift. */
export function shiftLabel(s: Shift): string {
  const h = (n: number) => `${n % 12 === 0 ? 12 : n % 12}:00${n < 12 ? "am" : "pm"}`;
  return `${h(s.start)} - ${h(s.end)}`;
}

/** Hours a shift lasts (overnight shifts wrap past midnight). */
export function shiftHours(s: Shift): number {
  return (s.end - s.start + 24) % 24 || 24;
}

/**
 * Shift target (plant rule, 2026-10-23): the standard shots per hour of the running machines ×
 * the hours the shift lasts. `standardPerHour` is that sum (the daily target / 24).
 */
export const shiftTarget = (standardPerHour: number, s: Shift) => standardPerHour * shiftHours(s);
