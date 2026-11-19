import "server-only";
import {
  addDays,
  forecastDays,
  machineChanges,
  mondayOf,
  movingAverage,
  periodChange,
  projectDay,
  projectDayByShifts,
  shiftFractionsLeft,
  sumForecast,
  trendPer30Days,
  weekdayStats,
  weekPlan,
  type DayForecast,
  type MachineChange,
  type PlanDay,
  type WeekdayStat,
} from "./analytics";
import { PLANT_TIME_ZONE } from "./db";
import {
  closedDays,
  collectorHealth,
  dayTargets,
  machineRecentVsBaseline,
  machineTotals,
  openDayTotals,
  reportCoverage,
  shiftDays,
  shiftTotals,
  unconfirmedReportDays,
  type ClosedDay,
  type DayTarget,
  type CollectorHealth,
  type MachineTotal,
  type OpenDay,
  type ShiftTotal,
} from "./queries";
import { lastClosedReportDay } from "./record";

/**
 * Everything the statistics screen and the export show, computed once from the history database.
 * Methods (stated on screen):
 *  - baseline = the last 8 weeks of closed production days;
 *  - a future day = the baseline average of its weekday, band ±1 standard deviation;
 *  - today's closing = shots so far + average of the last 3 complete hours × hours left;
 *  - trend = least-squares slope over the selected range; change = last 28 days vs the 28 before.
 */
export const BASELINE_DAYS = 56;
export const RECENT_DAYS = 7;

export type Statistics = {
  range: { from: string; to: string };
  coverage: {
    first: string | null;
    last: string | null;
    daysInRange: number;
    daysWithData: number;
    /** Days the report came back empty, left out of every figure until the plant confirms them. */
    unconfirmedDays: string[];
  };
  days: (ClosedDay & { avg7: number | null; target: number | null })[];
  totals: {
    shots: number;
    stops: number;
    stopS: number;
    avgPerDay: number;
    best: ClosedDay | null;
  };
  shifts: ShiftTotal[];
  weekdays: WeekdayStat[];
  machines: MachineTotal[];
  trendPer30: number;
  change28: number | null;
  machineDrops: MachineChange[];
  baseline: WeekdayStat[];
  /** The closed days the baseline was computed from (the forecast sheet lays them out). */
  baselineDays: ClosedDay[];
  today:
    | (OpenDay & {
        /** Main projection: shots so far + the usual rest of the day by shift (same weekday). */
        projected: number;
        /** Alternative: shots so far + the last complete hours' pace for the hours left. */
        projectedPace: number;
        sameWeekday: WeekdayStat;
        /** Same-weekday baseline days, shots per shift [1, 2, 3]. */
        weekdayShiftDays: { day: string; shifts: number[] }[];
        shiftMeans: number[];
        fractionsLeft: number[];
        /** Plant rule: Σ standard/h × 24 of the machines running today (null = not saved yet). */
        target: DayTarget | null;
      })
    | null;
  /** Open production days before today (closed by the report later). */
  pending: OpenDay[];
  month: {
    label: string;
    closed: number;
    pending: number;
    todayProjected: number;
    rest: { expected: number; low: number; high: number };
    expected: number;
    low: number;
    high: number;
    lastYearSameMonth: number | null;
  } | null;
  /**
   * Weekly plan (plant rule, 2026-10-23): Monday–Saturday only, Sunday does not count. Target =
   * today's daily target × 6; progress and projection also leave Sunday out.
   */
  week: {
    monday: string;
    saturday: string;
    target: number | null;
    closed: number;
    pending: number;
    todayProjected: number;
    rest: { expected: number; low: number; high: number };
    restDays: string[];
    expected: number;
    low: number;
    high: number;
  } | null;
  next7: DayForecast[];
  /** This week's plan (frozen on Monday) vs what really happened, Monday–Sunday. */
  weekPlan: { monday: string; baselineFrom: string; baselineTo: string; days: PlanDay[] };
  health: CollectorHealth[];
};

/** Last day of the month of a "YYYY-MM-01" date. */
function endOfMonth(monthStart: string): string {
  const next = new Date(`${monthStart}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return addDays(next.toISOString().slice(0, 10), -1);
}

export function rangeFrom(param: string | undefined, to: string, first: string | null): string {
  if (param === "todo") return first ?? addDays(to, -364);
  const n = Number(param);
  return addDays(to, -((Number.isFinite(n) && n > 0 ? n : 90) - 1));
}

export async function statistics(rangeParam?: string, now = new Date()): Promise<Statistics> {
  const tz = PLANT_TIME_ZONE;
  const to = lastClosedReportDay(now, tz);
  const coverage = await reportCoverage();
  const from = rangeFrom(rangeParam, to, coverage.first);
  const range = { from, to };

  const baselineRange = { from: addDays(to, -(BASELINE_DAYS - 1)), to };
  const [
    days,
    shifts,
    machines,
    baselineDays,
    baselineShifts,
    recentVsBase,
    open,
    health,
    targets,
    unconfirmed,
  ] = await Promise.all([
    closedDays(range),
    shiftTotals(range),
    machineTotals(range),
    closedDays(baselineRange),
    shiftDays(baselineRange),
    machineRecentVsBaseline(to, RECENT_DAYS, BASELINE_DAYS),
    openDayTotals(to, now),
    collectorHealth(),
    dayTargets({ from, to: addDays(to, 3) }),
    unconfirmedReportDays(range),
  ]);

  const avg7 = movingAverage(
    days.map((d) => d.shots),
    7,
  );
  const shots = days.reduce((a, d) => a + d.shots, 0);
  const best = days.reduce<ClosedDay | null>((b, d) => (!b || d.shots > b.shots ? d : b), null);
  const baseline = weekdayStats(baselineDays);

  const current = open.at(-1) ?? null;
  let today: Statistics["today"] = null;
  if (current) {
    const w = new Date(`${current.day}T00:00:00Z`).getUTCDay();
    const weekdayShiftDays = baselineDays
      .filter((d) => new Date(`${d.day}T00:00:00Z`).getUTCDay() === w)
      .map((d) => ({
        day: d.day,
        shifts: [1, 2, 3].map(
          (n) => baselineShifts.find((x) => x.day === d.day && x.shift === n)?.shots ?? 0,
        ),
      }));
    const shiftMeans = [0, 1, 2].map((i) =>
      weekdayShiftDays.length
        ? weekdayShiftDays.reduce((a, d) => a + d.shifts[i], 0) / weekdayShiftDays.length
        : 0,
    );
    const fractionsLeft = shiftFractionsLeft(current.hoursElapsed);
    today = {
      ...current,
      projected: projectDayByShifts(current.shots, shiftMeans, fractionsLeft),
      projectedPace: projectDay(current.shots, current.recentHours, 24 - current.hoursElapsed),
      sameWeekday: baseline[w],
      target: targets.find((x) => x.day === current.day) ?? null,
      weekdayShiftDays,
      shiftMeans,
      fractionsLeft,
    };
  }
  const pending = open.slice(0, -1);

  // Month of the day in progress: closed days + pending + today's projection + forecast of the rest.
  let month: Statistics["month"] = null;
  if (today) {
    const monthStart = `${today.day.slice(0, 8)}01`;
    const monthEnd = endOfMonth(monthStart);
    const lastYearStart = `${Number(monthStart.slice(0, 4)) - 1}${monthStart.slice(4)}`;
    const [closedInMonth, lastYear] = await Promise.all([
      closedDays({ from: monthStart, to }),
      closedDays({ from: lastYearStart, to: endOfMonth(lastYearStart) }),
    ]);
    const restDays: string[] = [];
    for (let d = addDays(today.day, 1); d <= monthEnd; d = addDays(d, 1)) restDays.push(d);
    const rest = sumForecast(forecastDays(baseline, restDays));
    const closed = closedInMonth.reduce((a, d) => a + d.shots, 0);
    const pendingShots = pending
      .filter((p) => p.day >= monthStart)
      .reduce((a, p) => a + p.shots, 0);
    const base = closed + pendingShots + today.projected;
    month = {
      label: new Intl.DateTimeFormat("es-MX", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${monthStart}T00:00:00Z`)),
      closed,
      pending: pendingShots,
      todayProjected: today.projected,
      rest,
      expected: base + rest.expected,
      low: base + rest.low,
      high: base + rest.high,
      lastYearSameMonth: lastYear.length ? lastYear.reduce((a, d) => a + d.shots, 0) : null,
    };
  }

  // Week of the day in progress, Monday–Saturday (Sunday is not part of the plan).
  let week: Statistics["week"] = null;
  if (today) {
    const monday = addDays(today.day, -((new Date(`${today.day}T00:00:00Z`).getUTCDay() + 6) % 7));
    const saturday = addDays(monday, 5);
    const isWorkday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0;
    const closedInWeek = (
      await closedDays({ from: monday, to: saturday < to ? saturday : to })
    ).filter((d) => isWorkday(d.day));
    const pendingInWeek = pending.filter(
      (p) => p.day >= monday && p.day <= saturday && isWorkday(p.day),
    );
    const todayCounts = today.day <= saturday && isWorkday(today.day);
    const restDays: string[] = [];
    for (let d = addDays(today.day, 1); d <= saturday; d = addDays(d, 1)) restDays.push(d);
    const rest = sumForecast(forecastDays(baseline, restDays));
    const closed = closedInWeek.reduce((a, d) => a + d.shots, 0);
    const pendingShots = pendingInWeek.reduce((a, p) => a + p.shots, 0);
    const todayProjected = todayCounts ? today.projected : 0;
    const base = closed + pendingShots + todayProjected;
    week = {
      monday,
      saturday,
      target: today.target && today.target.target > 0 ? today.target.target * 6 : null,
      closed,
      pending: pendingShots,
      todayProjected,
      rest,
      restDays,
      expected: base + rest.expected,
      low: base + rest.low,
      high: base + rest.high,
    };
  }

  const next7: string[] = [];
  for (let i = 1; i <= 7; i++) next7.push(addDays(today?.day ?? to, i));

  // This week's plan, frozen on Monday: forecast from the 8 closed weeks before that Monday.
  const planMonday = mondayOf(today?.day ?? addDays(to, 1));
  const planBaseline = { from: addDays(planMonday, -BASELINE_DAYS), to: addDays(planMonday, -1) };
  const [planBaselineDays, planClosed] = await Promise.all([
    closedDays(planBaseline),
    to >= planMonday ? closedDays({ from: planMonday, to }) : Promise.resolve([]),
  ]);

  return {
    range,
    coverage: {
      ...coverage,
      daysInRange: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1,
      daysWithData: days.length,
      unconfirmedDays: unconfirmed,
    },
    days: days.map((d, i) => ({
      ...d,
      avg7: avg7[i],
      target: targets.find((x) => x.day === d.day)?.target ?? null,
    })),
    totals: {
      shots,
      stops: days.reduce((a, d) => a + d.stops, 0),
      stopS: days.reduce((a, d) => a + d.stopS, 0),
      avgPerDay: days.length ? shots / days.length : 0,
      best,
    },
    shifts,
    weekdays: weekdayStats(days),
    machines,
    trendPer30: trendPer30Days(days),
    change28: periodChange(days, 28),
    machineDrops: machineChanges(recentVsBase),
    baseline,
    baselineDays,
    today,
    pending,
    month,
    week,
    next7: forecastDays(baseline, next7),
    weekPlan: {
      monday: planMonday,
      baselineFrom: planBaseline.from,
      baselineTo: planBaseline.to,
      days: weekPlan(
        planMonday,
        planBaselineDays,
        planClosed,
        pending,
        today ? { day: today.day, shots: today.shots } : null,
      ),
    },
    health,
  };
}
