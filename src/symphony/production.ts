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
