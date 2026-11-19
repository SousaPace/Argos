/**
 * High scrap alert (plant rule, 2026-10-27): a machine is flagged when scrap is at least 20 % of
 * its shots in the CURRENT shift, once the shift has at least 20 shots (so a machine just starting
 * is not flagged by a couple of warm-up rejects). Shift totals are the die cast screen's own
 * (./shifts: 23–7, 7–15, 15–23). Pure: client-safe.
 */
import { shiftCounts } from "./shifts";
import type { MachineStatus } from "./status";

export const SCRAP_ALERT_RATE = 0.2;
export const SCRAP_ALERT_MIN_SHOTS = 20;

export type ScrapAlert = { scrap: number; total: number; rate: number };

/** The current shift's scrap when it crosses the alert rule, null otherwise. */
export function scrapAlert(m: MachineStatus, hour: number): ScrapAlert | null {
  const { current } = shiftCounts(m.detail.hourlyShots, m.detail.hourlyScrap, hour);
  if (current.total < SCRAP_ALERT_MIN_SHOTS) return null;
  const rate = current.scrap / current.total;
  return rate >= SCRAP_ALERT_RATE ? { scrap: current.scrap, total: current.total, rate } : null;
}
