/**
 * What each machine actually ran, from Argos's own history of the die cast monitoring service:
 * shots per hour (machine_hour, back to 2023) and the die mounted (machine_state, only since
 * 2026-10-22). Consecutive hours with shots on the same die make one run, shown on /planeador as
 * COMPLETED (or "en curso" while it still runs).
 * - pieces = shots × cavities of that die, only where the cavities are known (never guessed);
 * - scrap is NOT subtracted: its meaning is pending with Quality.
 * Pure: client-safe.
 */
import { HOUR_MS } from "./calendar";

/** Shots of one machine in one hour; `hour` = wall-clock ms of the hour's start. */
export type ShotHour = { machine: string; hour: number; shots: number; scrap: number | null };

/** The die a machine had mounted from `since` to `until` (wall-clock ms). */
export type DieInterval = {
  machine: string;
  since: number;
  until: number;
  dieId: string | null;
  part: string | null;
};

export type Run = {
  machine: string;
  /** null = no record of the die (before 2026-10-22, or while the collector was down). */
  dieId: string | null;
  part: string | null;
  start: number;
  end: number;
  shots: number;
  /** null when some hour has no scrap figure. */
  scrap: number | null;
  cavities: number | null;
  /** shots × cavities; null without cavities. */
  pieces: number | null;
  status: "completado" | "en curso";
};

/** A new run starts when the die changes or the machine shot nothing for this long. */
const IDLE_SPLIT_MS = 8 * HOUR_MS;
/** A die record older than this does not say what was mounted (the collector was down). */
const STALE_MS = 2 * HOUR_MS;

/** Die mounted at `t`: the last interval started by then, if it is recent enough. */
function dieAt(intervals: DieInterval[], t: number): DieInterval | null {
  let found: DieInterval | null = null;
  for (const i of intervals) {
    if (i.since > t) break;
    found = i;
  }
  return found && found.until >= t - STALE_MS ? found : null;
}

export function buildRuns(
  hours: ShotHour[],
  intervals: DieInterval[],
  cavitiesOf: (dieId: string, machine: string) => number | null,
  now: number,
): Run[] {
  const byMachine = new Map<string, { hours: ShotHour[]; intervals: DieInterval[] }>();
  const slot = (m: string) => {
    if (!byMachine.has(m)) byMachine.set(m, { hours: [], intervals: [] });
    return byMachine.get(m)!;
  };
  for (const h of hours) if (h.shots > 0) slot(h.machine).hours.push(h);
  for (const i of intervals) slot(i.machine).intervals.push(i);

  const runs: Run[] = [];
  for (const [machine, data] of byMachine) {
    data.hours.sort((a, b) => a.hour - b.hour);
    data.intervals.sort((a, b) => a.since - b.since);
    let run: Run | null = null;
    for (const h of data.hours) {
      const die = dieAt(data.intervals, h.hour + HOUR_MS / 2);
      const dieId = die?.dieId ?? null;
      if (!run || run.dieId !== dieId || h.hour - run.end > IDLE_SPLIT_MS) {
        run = {
          machine,
          dieId,
          part: die?.part ?? null,
          start: h.hour,
          end: h.hour + HOUR_MS,
          shots: 0,
          scrap: 0,
          cavities: dieId ? cavitiesOf(dieId, machine) : null,
          pieces: null,
          status: "completado",
        };
        runs.push(run);
      }
      run.end = h.hour + HOUR_MS;
      run.shots += h.shots;
      run.scrap = run.scrap === null || h.scrap === null ? null : run.scrap + h.scrap;
    }
  }
  for (const r of runs) {
    r.pieces = r.cavities ? r.shots * r.cavities : null;
    // the hour now running is not over: its run is still going
    if (r.end > now) r.status = "en curso";
  }
  return runs.sort((a, b) => a.machine.localeCompare(b.machine) || a.start - b.start);
}
