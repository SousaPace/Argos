/**
 * Operational alerts derived from the live die cast screen feed: high scrap, unexpected stops and
 * lost communication. Stateless on purpose: every refresh recomputes them from the data, keyed by
 * kind + machine, so one anomaly is one alert (never duplicated across refreshes) and it disappears
 * when the condition clears. Durations come from the data (time since last shot, shift start), not
 * from when the screen happened to notice. Pure: client-safe.
 *
 * Notes from the data (2026-10-30): Symphony's "Fault" status is on ~30 % of the minutes machines
 * are producing, and "Down" / "Die setup" never appear, so a stop is detected by TIME WITHOUT A
 * SHOT, not by the status color; maintenance / mold change / planned stops cannot be told apart yet.
 */
import { SHIFTS, currentShiftIndex, shiftCounts } from "@/symphony/shifts";
import type { MachineFeed, MachineStatus } from "@/symphony/status";
import { ALERT_RULES, type AlertRules } from "./rules";

export type Severity = "critical" | "warning";
export type AlertKind = "scrap" | "stop" | "comms";

export type Alert = {
  /** Stable identity: kind + serial. Same anomaly → same key on every refresh. */
  key: string;
  kind: AlertKind;
  severity: Severity;
  ser: string;
  name: string;
  /** Short headline, e.g. "Scrap 46 % del turno". */
  title: string;
  /** One line of evidence. */
  detail: string;
  /** Shots affected: scrap shots, or shots not made while stopped / silent (estimate). */
  impact: number;
  /** Minutes the problem has lasted, when known. */
  minutes: number | null;
};

export type AlertSummary = {
  alerts: Alert[];
  critical: number;
  warning: number;
  /** Machines with no up-to-date data (all of them when Symphony does not answer). */
  noData: number;
  /** Symphony did not answer at all. */
  feedDown: boolean;
};

const STATUS_OFFLINE = 0;

/** 95 % Wilson score lower bound of a proportion k/n. */
export function wilsonLower(k: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = k / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

/** Shots in the last `hours` clock hours (index 0 = current hour). */
const recentShots = (m: MachineStatus, hours: number) =>
  m.detail.hourlyShots.slice(0, hours).reduce((a, x) => a + x, 0);

/** Shots per minute the machine was making lately: its standard if set, else its recent hours. */
function ratePerMinute(m: MachineStatus): number {
  if (m.detail.standardPerHour > 0) return m.detail.standardPerHour / 60;
  const hours = m.detail.hourlyShots.slice(1, 4).filter((x) => x > 0);
  return hours.length ? hours.reduce((a, x) => a + x, 0) / hours.length / 60 : 0;
}

function scrapAlert(m: MachineStatus, hour: number, r: AlertRules["scrap"]): Alert | null {
  const { current } = shiftCounts(m.detail.hourlyShots, m.detail.hourlyScrap, hour);
  if (current.total < r.minShots) return null;
  const rate = current.scrap / current.total;
  if (rate < r.rate) return null;
  // The machine's own normal: the other hours of the last 24 h (outside the current shift).
  // Index i = i hours ago; the current shift covers indices 0…(hours since it started).
  const shiftStartAgo = (((hour - SHIFTS[currentShiftIndex(hour)].start) % 24) + 24) % 24;
  let bShots = 0;
  let bScrap = 0;
  for (let i = shiftStartAgo + 1; i < 24; i++) {
    bShots += m.detail.hourlyShots[i] ?? 0;
    bScrap += m.detail.hourlyScrap[i] ?? 0;
  }
  const baseline = bShots >= r.baselineMinShots ? bScrap / bShots : null;
  const abnormal =
    baseline !== null && wilsonLower(current.scrap, current.total, r.confidenceZ) > baseline;
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  return {
    key: `scrap:${m.ser}`,
    kind: "scrap",
    severity: abnormal ? "critical" : "warning",
    ser: m.ser,
    name: m.name,
    title: `Scrap ${pct(rate)} del turno`,
    detail: `${current.scrap} de ${current.total} tiros · ${
      baseline === null
        ? "sin base propia para comparar"
        : abnormal
          ? `muy arriba de su normal (${pct(baseline)})`
          : `su normal: ${pct(baseline)}`
    } · según Symphony`,
    impact: current.scrap,
    minutes: null,
  };
}

function stopOrCommsAlert(
  m: MachineStatus,
  now: number,
  rules: AlertRules,
): { alert: Alert | null; noData: boolean } {
  const active = recentShots(m, rules.stop.activeWithinHours) > 0;
  if (!active || !m.lastShot) return { alert: null, noData: false };
  const minutes = Math.max(0, Math.floor((now - Date.parse(m.lastShot)) / 60_000));
  const lost = Math.round(minutes * ratePerMinute(m));
  if (m.status === STATUS_OFFLINE) {
    // Producing until recently, now Offline: Symphony lost it (or it was switched off). Unknown,
    // never read as a stop.
    if (recentShots(m, rules.comms.activeWithinHours) === 0) return { alert: null, noData: false };
    return {
      noData: true,
      alert: {
        key: `comms:${m.ser}`,
        kind: "comms",
        severity: "warning",
        ser: m.ser,
        name: m.name,
        title: "Sin comunicación",
        detail: `Offline en Symphony; producía hace ${minutes} min · verificar si se apagó o perdió conexión`,
        impact: lost,
        minutes,
      },
    };
  }
  if (minutes < rules.stop.warnMinutes) return { alert: null, noData: false };
  return {
    noData: false,
    alert: {
      key: `stop:${m.ser}`,
      kind: "stop",
      severity: minutes >= rules.stop.criticalMinutes ? "critical" : "warning",
      ser: m.ser,
      name: m.name,
      title: `Sin disparar ${minutes} min`,
      detail: `producía en las últimas ${rules.stop.activeWithinHours} h · ~${lost} tiros sin hacer · Symphony no distingue mantenimiento ni cambio de molde`,
      impact: lost,
      minutes,
    },
  };
}

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1 };

/** Most important first: severity, then shots affected, then duration. */
export function byImportance(a: Alert, b: Alert): number {
  return (
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    b.impact - a.impact ||
    (b.minutes ?? 0) - (a.minutes ?? 0)
  );
}

export function operationalAlerts(
  feed: MachineFeed | null,
  now: number,
  rules: AlertRules = ALERT_RULES,
): AlertSummary {
  if (!feed) return { alerts: [], critical: 0, warning: 0, noData: 0, feedDown: true };
  const alerts: Alert[] = [];
  let noData = 0;
  const seen = new Set<string>();
  for (const m of feed.machines) {
    if (seen.has(m.ser)) continue;
    seen.add(m.ser);
    const sc = scrapAlert(m, feed.hour, rules.scrap);
    if (sc) alerts.push(sc);
    const { alert, noData: nd } = stopOrCommsAlert(m, now, rules);
    if (alert) alerts.push(alert);
    if (nd) noData++;
  }
  alerts.sort(byImportance);
  return {
    alerts,
    critical: alerts.filter((a) => a.severity === "critical").length,
    warning: alerts.filter((a) => a.severity === "warning").length,
    noData,
    feedDown: false,
  };
}
