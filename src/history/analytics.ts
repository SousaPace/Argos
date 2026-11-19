/**
 * Statistics (what happened), analytics (patterns) and projections (what is likely next) over the
 * saved history. Pure functions; every method is simple and stated, so the screen can say how each
 * number was obtained. No targets here: the plant has not given one (shown as DATA GAP).
 */

export type DayTotal = { day: string; shots: number };

/** Weekday of a "YYYY-MM-DD" date, 0 = Sunday … 6 = Saturday. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
/** "los domingos", "los lunes"… */
export const weekdayPlural = (w: number) =>
  `${WEEKDAYS[w].toLowerCase()}${w === 0 || w === 6 ? "s" : ""}`;

/** The Stoppage Report's shifts, in hours from the 6:00 start of the production day. */
export const SHIFT_LENGTHS = [8.5, 8, 7.5];

/** Fraction of each shift still ahead, `hoursElapsed` hours after 6:00. */
export function shiftFractionsLeft(hoursElapsed: number): number[] {
  let start = 0;
  return SHIFT_LENGTHS.map((len) => {
    const left = Math.min(len, Math.max(0, start + len - hoursElapsed)) / len;
    start += len;
    return left;
  });
}

/**
 * Closing of a day in progress by its usual pattern: shots so far + for each shift, its average
 * on this weekday × the fraction of it still ahead. Unlike the recent pace, this knows that the
 * night shift produces less than the morning one.
 */
export function projectDayByShifts(soFar: number, shiftMeans: number[], fractionsLeft: number[]) {
  return soFar + shiftMeans.reduce((a, m, i) => a + m * (fractionsLeft[i] ?? 0), 0);
}

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

/** Trailing moving average (null until `n` values are available). */
export function movingAverage(values: number[], n: number): (number | null)[] {
  return values.map((_, i) => (i + 1 < n ? null : mean(values.slice(i + 1 - n, i + 1))));
}

export type WeekdayStat = { weekday: number; mean: number; sd: number; days: number };

/** Average shots per production day for each weekday (days without production count as 0). */
export function weekdayStats(days: DayTotal[]): WeekdayStat[] {
  return [0, 1, 2, 3, 4, 5, 6].map((w) => {
    const xs = days.filter((d) => weekday(d.day) === w).map((d) => d.shots);
    return { weekday: w, mean: mean(xs), sd: sd(xs), days: xs.length };
  });
}

export type DayForecast = { day: string; expected: number; low: number; high: number };

/**
 * Expected shots for future days = the average of the same weekday in the baseline, with a ±1
 * standard deviation band (never below 0).
 */
export function forecastDays(baseline: WeekdayStat[], days: string[]): DayForecast[] {
  return days.map((day) => {
    const b = baseline[weekday(day)];
    return {
      day,
      expected: b.mean,
      low: Math.max(0, b.mean - b.sd),
      high: b.mean + b.sd,
    };
  });
}

/** Sum of several forecasts: expected adds up; the band adds in quadrature (independent days). */
export function sumForecast(fs: DayForecast[]): { expected: number; low: number; high: number } {
  const expected = fs.reduce((a, f) => a + f.expected, 0);
  const spread = Math.sqrt(fs.reduce((a, f) => a + ((f.high - f.low) / 2) ** 2, 0));
  return { expected, low: Math.max(0, expected - spread), high: expected + spread };
}

/**
 * Closing of a day in progress: what is done so far plus the recent pace (average of the last
 * complete hours) for the hours left.
 */
export function projectDay(soFar: number, recentHours: number[], hoursLeft: number): number {
  return soFar + mean(recentHours) * Math.max(0, hoursLeft);
}

/** Least-squares slope of shots per day, expressed as change per 30 days. */
export function trendPer30Days(days: DayTotal[]): number {
  const n = days.length;
  if (n < 2) return 0;
  const xs = days.map((_, i) => i);
  const ys = days.map((d) => d.shots);
  const mx = mean(xs);
  const my = mean(ys);
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den ? (num / den) * 30 : 0;
}

/** Average of the last `n` days vs the `n` before them, as a fraction (+0.1 = 10 % more). */
export function periodChange(days: DayTotal[], n: number): number | null {
  if (days.length < 2 * n) return null;
  const recent = mean(days.slice(-n).map((d) => d.shots));
  const before = mean(days.slice(-2 * n, -n).map((d) => d.shots));
  return before > 0 ? recent / before - 1 : null;
}

export type MachineChange = {
  ser: string;
  name: string;
  recentAvg: number;
  baselineAvg: number;
  change: number;
};

/**
 * Each machine's recent average shots per day vs its own baseline average, sorted from the
 * biggest drop in shots per day (not in %, which explodes on small baselines). Machines without
 * a baseline are left out (no reference to compare with).
 */
export function machineChanges(
  rows: { ser: string; name: string; recentAvg: number; baselineAvg: number }[],
): MachineChange[] {
  return rows
    .filter((r) => r.baselineAvg > 0)
    .map((r) => ({ ...r, change: r.recentAvg / r.baselineAvg - 1 }))
    .sort((a, b) => a.recentAvg - a.baselineAvg - (b.recentAvg - b.baselineAvg));
}

/** Monday (production day) of the week `day` belongs to. */
export const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7));

export type PlanDay = DayForecast & {
  /** What really happened; null = not yet (future) or no data for a past day. */
  actual: number | null;
  state: "closed" | "pending" | "today" | "future" | "missing";
};

/**
 * The week's plan, frozen on Monday: the forecast of Monday–Sunday made with the 8 closed weeks
 * BEFORE that Monday (so it is the same number every day of the week), next to what really
 * happened each day. `closed` = days the Stoppage Report already closed; `pending` = finished days
 * it has not closed yet (from the hourly readings); `today` = the day in progress.
 */
export function weekPlan(
  monday: string,
  baselineDays: DayTotal[],
  closed: DayTotal[],
  pending: DayTotal[],
  today: DayTotal | null,
): PlanDay[] {
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
  const lastKnown = today?.day ?? pending.at(-1)?.day ?? closed.at(-1)?.day ?? "";
  return forecastDays(weekdayStats(baselineDays), days).map((f) => {
    const c = closed.find((d) => d.day === f.day);
    if (c) return { ...f, actual: c.shots, state: "closed" };
    const p = pending.find((d) => d.day === f.day);
    if (p) return { ...f, actual: p.shots, state: "pending" };
    if (today && today.day === f.day) return { ...f, actual: today.shots, state: "today" };
    return { ...f, actual: null, state: f.day < lastKnown ? "missing" : "future" };
  });
}
