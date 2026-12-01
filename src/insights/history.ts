/**
 * "Comportamiento destacado" of the history screen (Argos 2.0, 2026-12-01): which machines spent
 * the largest share of their RECORDED time in Fault, and which have the least state recorded.
 * Deterministic from the per-machine time per status the screen already computes (byStatus,
 * recordedMs); never infers a cause, never builds a composite index. Pure: client-safe.
 *
 * Rules:
 * - Only recorded time counts: a share is status time / recorded time of that machine, never of the
 *   window (time without data is not Offline, not OK, not anything).
 * - Machines without any recorded state are left out (and counted, so they are not hidden).
 * - Shares are only compared between machines with a similar amount of recorded time (see
 *   COMPARABLE_MIN_SHARE): 100 % Fault over 10 minutes is not comparable with 20 % over 24 h.
 * - Every figure carries its denominator (the recorded time behind it).
 */
import { captureLevel, type CaptureLevel } from "@/metrics/quality";

/** Symphony status code of Fault (src/symphony/status.ts). */
export const FAULT = 3;

/** How many machines a section shows at most. */
export const TOP_N = 3;

/**
 * A machine enters a share ranking only if its recorded time is at least this share (50 %) of the
 * best-covered machine's. Reason: a share over a few minutes of record is not comparable with one
 * over the whole period, and ranking them together would put short, partial records on top. A
 * technical default to keep comparisons fair, not a plant rule.
 */
export const COMPARABLE_MIN_SHARE = 0.5;

/**
 * Below this spread between the best and the worst recorded coverage (1 percentage point) the
 * machines are not ranked by coverage: they all have the same coverage (typically a collector
 * outage that hit the whole plant) and a ranking would only reflect rounding noise.
 */
export const COVERAGE_SPREAD_MIN = 0.01;

/** What the module needs from each machine of the screen. */
export type MachineStateInput = {
  id: string;
  name: string;
  /** Time per status code in the window, `null` = no data. Null = not in Symphony (no record). */
  byStatus: ReadonlyMap<number | null, number> | null;
  /** Time with a known status in the window (the base of every share). */
  recordedMs: number;
};

export type RankedMachine = {
  id: string;
  name: string;
  /** 0–1: status time / recorded time (share rankings) or recorded / window (coverage). */
  share: number;
  /** `share` as the whole percent shown. */
  pct: number;
  /** Time in the status (share rankings) or recorded time (coverage). */
  ms: number;
  /** The machine's recorded time: the denominator shown next to the share. */
  recordedMs: number;
};

export type ShareRanking = {
  code: number;
  /** At most TOP_N machines with time in the status, largest share first. */
  top: RankedMachine[];
  /** Machines not shown that tie with the last one shown (same whole percent). */
  tiedBeyond: number;
  /** Comparable machines that recorded some time in the status. */
  withStatus: number;
  /** Comparable machines considered (with or without time in the status). */
  compared: number;
};

export type CoverageInsight =
  /** Spread below COVERAGE_SPREAD_MIN: no ranking, one figure for all. */
  | { kind: "uniform"; pct: number; machines: number }
  /** Least covered first. */
  | { kind: "ranked"; lowest: RankedMachine[]; tiedBeyond: number; machines: number };

export type HistoryBehavior = {
  fault: ShareRanking;
  coverage: CoverageInsight;
  /** The period's length: the denominator of each machine's coverage. */
  windowMs: number;
  /** Machines with some recorded state. */
  withData: number;
  /** Machines in Symphony without any recorded state in the window (left out). */
  withoutData: number;
  /** With data but below COMPARABLE_MIN_SHARE of the best record (left out of share rankings). */
  notComparable: number;
  /** Recorded state time of every machine in Symphony, and what a full record would be. */
  recordedMs: number;
  expectedMs: number;
  /** Level of the state record itself (same thresholds as the plant capture). */
  stateLevel: CaptureLevel;
  /**
   * False when the plant capture or the state record is not complete: the panel then says it is
   * based on the recorded hours only and does not represent the whole period.
   */
  representative: boolean;
};

/**
 * Behavior of the period, or null when there is nothing to base it on (no machine with recorded
 * state, or an empty window).
 *
 * @param plantCapture level of the plant's shot capture (captureLevel of hourlyTotals).
 */
export function historyBehavior(
  machines: MachineStateInput[],
  windowMs: number,
  plantCapture: CaptureLevel,
): HistoryBehavior | null {
  if (!(windowMs > 0)) return null;
  const inSymphony = machines.filter((m) => m.byStatus !== null);
  const withData = inSymphony.filter((m) => m.recordedMs > 0);
  if (withData.length === 0) return null;

  const best = Math.max(...withData.map((m) => m.recordedMs));
  const comparable = withData.filter((m) => m.recordedMs >= best * COMPARABLE_MIN_SHARE);
  const recordedMs = inSymphony.reduce((a, m) => a + Math.max(0, m.recordedMs), 0);
  const expectedMs = windowMs * inSymphony.length;
  const coverage = expectedMs > 0 ? recordedMs / expectedMs : 0;
  const stateLevel = captureLevel({
    expectedMachineHours: expectedMs / 3_600_000,
    capturedMachineHours: recordedMs / 3_600_000,
    coverage,
    inProgressHours: 0,
    missing: [],
  });

  return {
    fault: shareRanking(comparable, FAULT),
    coverage: coverageInsight(withData, windowMs),
    windowMs,
    withData: withData.length,
    withoutData: inSymphony.length - withData.length,
    notComparable: withData.length - comparable.length,
    recordedMs,
    expectedMs,
    stateLevel,
    representative: plantCapture === "completa" && stateLevel === "completa",
  };
}

/** Machines by share of their recorded time in `code`, largest first; only those with some time. */
export function shareRanking(machines: MachineStateInput[], code: number): ShareRanking {
  const ranked = machines
    .filter((m) => m.recordedMs > 0 && m.byStatus)
    .map((m) => {
      const ms = m.byStatus!.get(code) ?? 0;
      return ranked1(m, ms / m.recordedMs, ms);
    })
    .filter((x) => x.ms > 0)
    // ties: more recorded time first (a better-founded share), then by name
    .sort((a, b) => b.share - a.share || b.recordedMs - a.recordedMs || byName(a, b));
  const { shown, tiedBeyond } = firstN(ranked);
  return {
    code,
    top: shown,
    tiedBeyond,
    withStatus: ranked.length,
    compared: machines.filter((m) => m.recordedMs > 0 && m.byStatus).length,
  };
}

/** Least recorded coverage of the window first, or one figure when they all have the same. */
export function coverageInsight(machines: MachineStateInput[], windowMs: number): CoverageInsight {
  const ranked = machines
    .filter((m) => m.recordedMs > 0 && windowMs > 0)
    .map((m) => ranked1(m, Math.min(1, m.recordedMs / windowMs), m.recordedMs))
    .sort((a, b) => a.share - b.share || byName(a, b));
  if (ranked.length === 0) return { kind: "uniform", pct: 0, machines: 0 };
  const spread = ranked.at(-1)!.share - ranked[0].share;
  if (spread < COVERAGE_SPREAD_MIN) {
    const mean = ranked.reduce((a, x) => a + x.share, 0) / ranked.length;
    return { kind: "uniform", pct: Math.round(mean * 100), machines: ranked.length };
  }
  const { shown, tiedBeyond } = firstN(ranked);
  return { kind: "ranked", lowest: shown, tiedBeyond, machines: ranked.length };
}

/** Hours as the panel writes them: "45 min", "5.4 h", "18 h". */
export function formatHours(ms: number): string {
  const min = Math.round(Math.max(0, ms) / 60_000);
  if (min < 60) return `${min} min`;
  const h = min / 60;
  return h < 10 ? `${(Math.round(h * 10) / 10).toString()} h` : `${Math.round(h)} h`;
}

function ranked1(m: MachineStateInput, share: number, ms: number): RankedMachine {
  return {
    id: m.id,
    name: m.name,
    share,
    pct: Math.round(share * 100),
    ms,
    recordedMs: m.recordedMs,
  };
}

/** The first TOP_N, plus how many of the rest tie with the last one shown (same whole percent). */
function firstN(ranked: RankedMachine[]): { shown: RankedMachine[]; tiedBeyond: number } {
  const shown = ranked.slice(0, TOP_N);
  const last = shown.at(-1);
  const tiedBeyond = last ? ranked.slice(TOP_N).filter((x) => x.pct === last.pct).length : 0;
  return { shown, tiedBeyond };
}

function byName(a: RankedMachine, b: RankedMachine): number {
  return a.name.localeCompare(b.name, "es", { numeric: true });
}
