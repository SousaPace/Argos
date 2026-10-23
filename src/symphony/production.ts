/**
 * Plant production figures computed from the die cast monitoring feed. Only what the feed records:
 * shots (not pieces — the feed has no cavities per die), scrap, and the service's own
 * performance / quality / OEE per machine. Pure: client-safe.
 */
import type { MachineFeed, MachineStatus } from "./status";

/** Shots in the past 60 minutes (ok + out of process limit + faulted), as the detail panel counts. */
export function pastHourShots(m: MachineStatus): number {
  return m.detail.ok + m.detail.outOfProcess + m.detail.faulted;
}

/** Sum of an "hours ago" array from 00:00 to now (index `hour` down to 0): the calendar day. */
export function sinceMidnight(hourly: number[], hour: number): number {
  let total = 0;
  for (let i = 0; i <= hour; i++) total += hourly[i] ?? 0;
  return total;
}

export type RunningMachine = {
  machine: MachineStatus;
  shotsLastHour: number;
  shotsToday: number;
  scrapToday: number;
};

export type Production = {
  machineCount: number;
  /** Machines with at least one shot in the past hour. */
  running: RunningMachine[];
  /** Every machine with today's totals, for per-machine charts. */
  all: RunningMachine[];
  /** Distinct die numbers / part numbers on the running machines. */
  dies: string[];
  parts: string[];
  shotsToday: number;
  scrapToday: number;
  shotsYesterday: number;
  /** Plain average of the service's per-machine performance over the running machines (percent). */
  runningAvgPerformance: number;
  statusCounts: Map<number, number>;
  modeCounts: Map<number, number>;
};

export function production(feed: MachineFeed): Production {
  const all = feed.machines.map((machine) => ({
    machine,
    shotsLastHour: pastHourShots(machine),
    shotsToday: sinceMidnight(machine.detail.hourlyShots, feed.hour),
    scrapToday: sinceMidnight(machine.detail.hourlyScrap, feed.hour),
  }));
  const running = all.filter((r) => r.shotsLastHour > 0);
  const distinct = (values: (string | null)[]) =>
    [...new Set(values.filter((v): v is string => !!v))].sort();
  const count = (values: number[]) => {
    const map = new Map<number, number>();
    for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
    return map;
  };
  return {
    machineCount: feed.machines.length,
    running,
    all,
    dies: distinct(running.map((r) => r.machine.detail.dieId)),
    parts: distinct(running.map((r) => r.machine.part)),
    shotsToday: sinceMidnight(feed.plant.hourlyShots, feed.hour),
    scrapToday: sinceMidnight(feed.plant.hourlyScrap, feed.hour),
    shotsYesterday: feed.plant.dailyShots[1] ?? 0,
    runningAvgPerformance: running.length
      ? (running.reduce((a, r) => a + r.machine.perf, 0) / running.length) * 100
      : 0,
    statusCounts: count(feed.machines.map((m) => m.status)),
    modeCounts: count(feed.machines.map((m) => m.mode)),
  };
}

/** Hour the production day starts (Symphony's Stoppage Report window: 6:00 → 6:00). */
export const PRODUCTION_DAY_START_HOUR = 6;

/** Shots of an "hours ago" array since the production day started (6:00) up to now. */
export function sinceDayStart(hourly: number[], hour: number): number {
  return sinceMidnight(hourly, (hour - PRODUCTION_DAY_START_HOUR + 24) % 24);
}

export type DailyTarget = {
  /** Σ standard shots/h × 24 over the machines that ran today and have a standard. */
  target: number;
  /** Machines that ran today (≥ 1 shot since 6:00), with their standard and shots. */
  running: { machine: MachineStatus; standardPerHour: number; shots: number }[];
  /** Running machines without a standard in Symphony: left out of the target. */
  withoutStandard: MachineStatus[];
  /** Shots of the production day so far, all machines. */
  shots: number;
};

/**
 * The plant's daily target, as defined by the plant (2026-10-23): the sum of the standard shots
 * per hour of the machines that are running, × 24 hours. "Running" = at least one shot since the
 * production day started at 6:00, so a machine stopped for a while does not drop out.
 */
export function dailyTarget(feed: MachineFeed): DailyTarget {
  const running = feed.machines
    .map((machine) => ({
      machine,
      standardPerHour: machine.detail.standardPerHour,
      shots: sinceDayStart(machine.detail.hourlyShots, feed.hour),
    }))
    .filter((r) => r.shots > 0);
  return {
    target: running.reduce((a, r) => a + (r.standardPerHour > 0 ? r.standardPerHour * 24 : 0), 0),
    running,
    withoutStandard: running.filter((r) => !(r.standardPerHour > 0)).map((r) => r.machine),
    shots: feed.machines.reduce((a, m) => a + sinceDayStart(m.detail.hourlyShots, feed.hour), 0),
  };
}
