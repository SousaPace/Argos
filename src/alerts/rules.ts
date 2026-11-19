/**
 * Thresholds of the "Atención operativa" panel. Each one says where it comes from; change them
 * here (one place) when the plant sets official values. Pure: client-safe.
 */
import { SCRAP_ALERT_MIN_SHOTS, SCRAP_ALERT_RATE } from "@/symphony/scrap-alert";

export const ALERT_RULES = {
  scrap: {
    /** Warning: the plant's high scrap rule (2026-10-27): ≥ 20 % of the current shift… */
    rate: SCRAP_ALERT_RATE,
    /** …once the shift has ≥ 20 shots. */
    minShots: SCRAP_ALERT_MIN_SHOTS,
    /**
     * Critical: the shift's scrap is ABNORMAL for that machine — the 95 % Wilson lower bound of the
     * shift rate is above its own rate over the other hours of the last 24 h. Volume counts by
     * itself: 2 shots cannot prove anything, 1,000 can.
     */
    confidenceZ: 1.96,
    /** A machine's own baseline needs at least this many shots outside the shift to be usable. */
    baselineMinShots: 100,
  },
  stop: {
    /**
     * Minutes without a shot. From Symphony's Stoppage Report, last 90 days (measured 2026-10-30):
     * an average stop lasts 6.8 min (p50), 21.5 min (p90), 70.9 min (p99). Warning = longer than 9
     * stops in 10; critical = longer than 99 in 100.
     */
    warnMinutes: 22,
    criticalMinutes: 71,
    /** Only machines that were producing: shots in the last N hours (so idle machines don't alert). */
    activeWithinHours: 3,
  },
  comms: {
    /** An Offline machine counts as "sin datos" if it produced within the last N hours. */
    activeWithinHours: 3,
  },
} as const;

export type AlertRules = typeof ALERT_RULES;
