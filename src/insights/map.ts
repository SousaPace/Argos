/**
 * Derived figures of the map screen (Argos 2.0, 2026-12-01): the plant summary of the side panel
 * and how the operational alerts (src/alerts) are grouped per machine for the machine matrix and
 * the map's tags. Deterministic from data the screen already has (the Symphony feed's production()
 * and operationalAlerts()); no new rule, no new threshold. Pure: client-safe.
 *
 * Rules:
 * - Two universes are never mixed: Symphony reports its machines (it includes some that are not
 *   drawn, e.g. DCM 47) and the map draws its own (some Symphony does not report, e.g. DCM 32/33/36).
 *   Each count says which one it is.
 * - Missing data stays missing: no Symphony answer → no summary (null), never zeros; no shots today
 *   → no scrap share (null), never 0 %.
 * - Shots are not pieces, and Symphony's scrap is its own classification (not rejected pieces
 *   confirmed by Quality).
 */
import type { Alert, AlertKind, AlertSummary, Severity } from "@/alerts/alerts";
import type { Production } from "@/symphony/production";

export type PlantSummary = {
  /** Machines with at least one shot in the past hour (Symphony's universe). */
  running: number;
  /** Machines Symphony reports. */
  symphony: number;
  /** Machines drawn on the map. */
  drawn: number;
  /** Of the drawn ones, how many Symphony reports. */
  drawnWithData: number;
  /** Names of machines Symphony reports that are not drawn on the map, sorted by number. */
  offMap: string[];
  /** Plant shots since 00:00 (calendar day, Symphony's plant totals). */
  shotsToday: number;
  shotsYesterday: number;
  /** Shots Symphony classified as scrap since 00:00. */
  scrapToday: number;
  /** scrapToday / shotsToday; null when there were no shots today (never 0 %). */
  scrapShare: number | null;
};

/** Share of `part` in `whole`; null when there is no whole to divide by. */
export function share(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

/** DCM number of a machine name, for sorting ("DCM 8" → 8); names without one go last. */
export function machineNumber(name: string): number {
  const n = /\d+/.exec(name);
  return n ? Number(n[0]) : Number.POSITIVE_INFINITY;
}

/** Sort by DCM number, then by name (stable and deterministic on ties). */
export function byMachineNumber(a: string, b: string): number {
  return machineNumber(a) - machineNumber(b) || a.localeCompare(b);
}

/**
 * The side panel's "Resumen de planta". `prod` = production() of the current feed (null = Symphony
 * did not answer → null). `mapSerials` = the serial each machine drawn on the map is matched to in
 * the feed (null when Symphony does not report it).
 */
export function plantSummary(
  prod: Production | null,
  mapSerials: (string | null)[],
): PlantSummary | null {
  if (!prod) return null;
  const onMap = new Set(mapSerials.filter((s): s is string => !!s));
  const offMap = [
    ...new Set(prod.all.filter((r) => !onMap.has(r.machine.ser)).map((r) => r.machine.name)),
  ].sort(byMachineNumber);
  return {
    running: prod.running.length,
    symphony: prod.machineCount,
    drawn: mapSerials.length,
    drawnWithData: mapSerials.filter((s) => !!s).length,
    offMap,
    shotsToday: prod.shotsToday,
    shotsYesterday: prod.shotsYesterday,
    scrapToday: prod.scrapToday,
    scrapShare: share(prod.scrapToday, prod.shotsToday),
  };
}

export type MachineAlerts = {
  /** The most severe of its alerts. */
  severity: Severity;
  /** Its alerts, in the summary's order (most important first). */
  alerts: Alert[];
};

/** The alerts of each machine, keyed by serial, with the highest severity among them. */
export function alertsBySerial(summary: AlertSummary): Map<string, MachineAlerts> {
  const out = new Map<string, MachineAlerts>();
  for (const a of summary.alerts) {
    const cur = out.get(a.ser);
    if (!cur) out.set(a.ser, { severity: a.severity, alerts: [a] });
    else {
      cur.alerts.push(a);
      if (a.severity === "critical") cur.severity = "critical";
    }
  }
  return out;
}

export type MapTag = {
  kind: Exclude<AlertKind, "scrap">;
  severity: Severity;
  /** Short uppercase text for the map, e.g. "SIN DISP. 115 min" / "SIN COM.". */
  text: string;
};

/**
 * The tag a machine's stop or lost-communication alert shows on the map (scrap has its own tag).
 * A machine has at most one of them (src/alerts: Offline → comms, otherwise stop); if both were
 * given, the more severe one wins, then the first.
 */
export function mapTag(alerts: Alert[]): MapTag | null {
  const pick = alerts
    .filter((a) => a.kind !== "scrap")
    .reduce<Alert | null>(
      (best, a) => (!best || (a.severity === "critical" && best.severity !== "critical") ? a : best),
      null,
    );
  if (!pick || pick.kind === "scrap") return null;
  return {
    kind: pick.kind,
    severity: pick.severity,
    text:
      pick.kind === "stop"
        ? pick.minutes === null
          ? "SIN DISP."
          : `SIN DISP. ${pick.minutes} min`
        : "SIN COM.",
  };
}

/** Severity names, as the "Atención operativa" panel shows them. */
export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Crítica",
  warning: "Advertencia",
};

/** One alert as a tooltip line, e.g. "Crítica: Sin disparar 115 min". */
export function alertLine(a: Alert): string {
  return `${SEVERITY_LABEL[a.severity]}: ${a.title}`;
}
