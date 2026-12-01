/**
 * Readings of the production board (Argos 2.0, 2026-12-01): progress against the plant's existing
 * targets, how much of the period has elapsed, scrap share, the activity partition of the Symphony
 * universe and the per-machine performance class. Deterministic from the monitoring feed the board
 * already has; no new formula, no "expected by now" production, never "atrasado". Pure: client-safe.
 *
 * Rules:
 * - A share needs a positive, finite denominator; otherwise it is `null` ("—"), never 0.
 * - Progress compares counts of the same window (production day 6:00–6:00 vs the daily target, the
 *   current shift vs the shift target). Elapsed time is shown next to it as a neutral reference,
 *   not as a target.
 * - Elapsed time is computed from the feed's hour. Minutes come from the server read only when that
 *   read falls in the same hour as the feed; otherwise the hour granularity is used (completed
 *   hours only), and the result says so.
 */
import { PRODUCTION_DAY_START_HOUR, pastHourShots } from "@/symphony/production";
import { shiftHours, type Shift } from "@/symphony/shifts";
import type { MachineStatus } from "@/symphony/status";

/** Symphony status code of Offline (src/symphony/status.ts). */
export const OFFLINE = 0;

/** n ÷ d, or null when d is not a positive finite number or n is not finite. */
export function share(n: number, d: number): number | null {
  if (!Number.isFinite(n) || !Number.isFinite(d) || d <= 0) return null;
  return n / d;
}

/** A share as a whole percent ("21 %"), or "—" when there is none. */
export function pctLabel(fraction: number | null): string {
  return fraction === null ? "—" : `${Math.round(fraction * 100)} %`;
}

export type GoalProgress = {
  done: number;
  /** null = no target (no machine with a standard ran in the window). */
  target: number | null;
  /** done ÷ target (can exceed 1), null without a target. */
  fraction: number | null;
  /** Fill of the progress bar, 0–1 (capped at the target). */
  fill: number;
};

/** Progress of a count against its target of the same window. */
export function goalProgress(done: number, target: number): GoalProgress {
  const t = Number.isFinite(target) && target > 0 ? target : null;
  const d = Number.isFinite(done) && done > 0 ? done : 0;
  const fraction = t === null ? null : d / t;
  return { done: d, target: t, fraction, fill: fraction === null ? 0 : Math.min(1, fraction) };
}

export type Elapsed = {
  /** 0–1 of the period elapsed. */
  fraction: number;
  /** Hours elapsed (with the minutes' fraction when known). */
  hours: number;
  /** Length of the period, hours. */
  periodHours: number;
  /** "minute": hour + minutes known. "hour": only the current hour, completed hours counted. */
  granularity: "minute" | "hour";
};

/**
 * Share of a period (starting at `startHour`, lasting `periodHours`) elapsed at `hour`:`minute`.
 * Without minutes only the completed hours count (lower bound). Periods wrap past midnight.
 */
export function elapsedInPeriod(
  startHour: number,
  periodHours: number,
  hour: number,
  minute: number | null,
): Elapsed | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !(periodHours > 0)) return null;
  const known = minute !== null && Number.isFinite(minute) && minute >= 0 && minute < 60;
  const whole = (((hour - startHour) % 24) + 24) % 24;
  const hours = Math.min(periodHours, whole + (known ? minute / 60 : 0));
  return {
    fraction: hours / periodHours,
    hours,
    periodHours,
    granularity: known ? "minute" : "hour",
  };
}

/** Elapsed share of the production day (6:00 → 6:00). */
export function dayElapsed(hour: number, minute: number | null): Elapsed | null {
  return elapsedInPeriod(PRODUCTION_DAY_START_HOUR, 24, hour, minute);
}

/** Elapsed share of a shift. */
export function shiftElapsed(shift: Shift, hour: number, minute: number | null): Elapsed | null {
  return elapsedInPeriod(shift.start, shiftHours(shift), hour, minute);
}

/**
 * Minute of the server read in the plant's time zone, only when the read falls in the feed's own
 * hour (else null: the clocks disagree or the read is from another hour, so only the hour is used).
 */
export function readMinute(readAtIso: string, timeZone: string, feedHour: number): number | null {
  const date = new Date(readAtIso);
  if (Number.isNaN(date.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    }).formatToParts(date);
  } catch {
    return null; // unknown time zone
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const hour = get("hour") % 24;
  const minute = get("minute");
  return hour === feedHour && Number.isFinite(minute) ? minute : null;
}

/** "transcurrido 15 % del día (09:39)" / "hora actual 9 · transcurrido 12 % del día (horas completas)". */
export function elapsedLabel(e: Elapsed | null, period: string, hour: number, minute: number | null): string {
  if (!e) return `sin hora del servicio: no se calcula el tiempo transcurrido del ${period}`;
  const pct = Math.round(e.fraction * 100);
  if (e.granularity === "minute" && minute !== null) {
    const hh = String(hour).padStart(2, "0");
    const mm = String(minute).padStart(2, "0");
    return `transcurrido ${pct} % del ${period} (${hh}:${mm})`;
  }
  return `hora actual ${hour} · transcurrido ${pct} % del ${period} (horas completas)`;
}

export type Activity = {
  /** Machines the feed reports (the Symphony universe). */
  total: number;
  /** ≥ 1 shot in the past hour (= "corriendo"). */
  withShots: number;
  /** No shot in the past hour. withShots + withoutShots = total. */
  withoutShots: number;
  /** Of `withoutShots`, those whose state is Offline. */
  withoutShotsOffline: number;
  /** Offline now but with shots in the past hour (went Offline after shooting). */
  withShotsOffline: number;
};

/** Partition of the Symphony universe by shots in the past hour, with Offline inside each part. */
export function activity(machines: readonly MachineStatus[]): Activity {
  let withShots = 0;
  let withoutShotsOffline = 0;
  let withShotsOffline = 0;
  for (const m of machines) {
    const shot = pastHourShots(m) > 0;
    const offline = m.status === OFFLINE;
    if (shot) withShots++;
    if (offline && shot) withShotsOffline++;
    if (offline && !shot) withoutShotsOffline++;
  }
  return {
    total: machines.length,
    withShots,
    withoutShots: machines.length - withShots,
    withoutShotsOffline,
    withShotsOffline,
  };
}

/** Performance of a machine against its standard, as the whole percent the board shows. */
export function performancePct(perf: number): number | null {
  return Number.isFinite(perf) ? Math.round(perf * 100) : null;
}

/**
 * At or above the standard (100 %), judged on the whole percent shown so the color never
 * contradicts the label (99.6 % reads "100 %" and counts as at the standard). 100 % is the
 * standard itself, not a new threshold.
 */
export function atStandard(perf: number): boolean {
  const pct = performancePct(perf);
  return pct !== null && pct >= 100;
}
