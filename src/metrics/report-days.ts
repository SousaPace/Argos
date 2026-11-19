/**
 * Days of Symphony's Stoppage Report (its production day 6:00→6:00), classified before any
 * average: a day the report returned EMPTY (no machine at all) is not assumed to be a zero-
 * production day until the plant confirms it (plant shutdown vs report failure): it is left out
 * of averages and listed. A day never fetched is unknown too. Pure: client-safe.
 */
import { compareSources, type Agreement } from "./quality";

export type ReportDay = { day: string; shots: number; machines: number };

export type DayClass = "with_production" | "empty_unconfirmed";

export function classifyReportDay(d: ReportDay): DayClass {
  return d.machines === 0 ? "empty_unconfirmed" : "with_production";
}

export type DailyAverage = {
  /** Σ shots ÷ days with production. */
  perProductionDay: number | null;
  productionDays: number;
  shots: number;
  /** Days the report came back empty: excluded until the plant says what they were. */
  unconfirmedDays: string[];
  /** Days in [from, to] with no report saved at all (never fetched). */
  missingDays: string[];
};

export function dailyAverage(days: ReportDay[], allDays: string[]): DailyAverage {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const production = days.filter((d) => classifyReportDay(d) === "with_production");
  const shots = production.reduce((a, d) => a + d.shots, 0);
  return {
    perProductionDay: production.length ? shots / production.length : null,
    productionDays: production.length,
    shots,
    unconfirmedDays: days
      .filter((d) => classifyReportDay(d) === "empty_unconfirmed")
      .map((d) => d.day),
    missingDays: allDays.filter((d) => !byDay.has(d)),
  };
}

/**
 * Reconciliation of one closed production day: the live hourly history summed over the report's
 * own window (6:00→6:00, the REPORT's definition, used only to compare like with like) against the
 * report's total. Only meaningful when the hourly history covers the 24 hours of that day.
 */
export function reconcileDay(
  hourlyShots: number,
  hourlyCoverage: number,
  reportShots: number,
): Agreement {
  if (hourlyCoverage < 1)
    return {
      status: "not_compared",
      reason: `historial por hora incompleto ese día (${Math.round(hourlyCoverage * 100)} %)`,
    };
  return compareSources(hourlyShots, reportShots, "symphony.stoppage_report");
}
