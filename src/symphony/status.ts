/**
 * Machine status and mode of the die cast monitoring screen (http://<host>:8080, "Symphony").
 * Codes, labels and colors copied from that screen's own code (Scripts/Overview/vMachine.js,
 * 2026-10-21) so the map shows exactly what the plant already sees there. Pure: client-safe.
 */
import { STATUS as TOKENS } from "@/ui/tokens";

export type MachineStatus = {
  ser: string; // serial the screen matches machines by, e.g. "DCM1"
  name: string; // e.g. "DCM 1"
  status: number;
  mode: number;
  cycleTime: number; // seconds, last cycle
  perf: number; // fraction (1.16 = 116%)
  lastShot: string | null; // ISO
  part: string | null;
  partName: string | null;
  /** Detail the screen shows when a machine is opened (Scripts/Overview/overviewDetail.js). */
  detail: MachineDetail;
};

export type MachineDetail = {
  make: string | null;
  model: string | null;
  shotCount: number;
  dieId: string | null;
  customer: string | null;
  // past hour performance
  avgCycleTime: number; // seconds; 0 = no shots
  standardPerHour: number; // 0 = not set ("N/A" on the screen)
  quality: number; // fraction, past hour: ok / (ok + out of process + faulted)
  oee: number; // percent, past hour: perf × quality × availability (availability is always 1 today)
  ok: number;
  outOfProcess: number;
  faulted: number;
  // history, index 0 = current hour / today, going back
  hourlyShots: number[]; // 24
  hourlyScrap: number[]; // 24
  hourlyStartup: number[]; // 24, warm-up shots
  dailyShots: number[]; // 10
  /** The service sends zeros here for every machine (only the plant total is filled): don't chart
   * it per machine. Today's scrap per machine comes from hourlyScrap. */
  dailyScrap: number[]; // 10
};

/** Plant totals as the service computes them. */
export type PlantTotals = {
  // history, index 0 = current hour / today (calendar day from 00:00), going back
  hourlyShots: number[]; // 24
  hourlyScrap: number[]; // 24
  hourlyStartup: number[]; // 24
  dailyShots: number[]; // 10
  dailyScrap: number[]; // 10
  dailyStartup: number[]; // 10
  /** Percent; the service's plain average over every machine not Offline, idle ones counting 0. */
  avgPerformance: number;
  avgQuality: number;
  avgOee: number;
};

/** What the service answers: machines plus its own clock hour, which the history arrays key off. */
export type MachineFeed = {
  /** Plant hour (0–23) as the service sees it; hourlyShots[0] is this hour. */
  hour: number;
  machines: MachineStatus[];
  plant: PlantTotals;
};

/**
 * Codes and labels as the screen; the tones are Argos's (2026-11-30 redesign, src/ui/tokens.ts):
 * same meaning, softer than the screen's pure blue/yellow/red.
 */
const STATUS: Record<number, { label: string; color: string; ink: string }> = {
  0: { label: "Offline", ...TOKENS.offline },
  1: { label: "OK", ...TOKENS.ok },
  2: { label: "Process", ...TOKENS.process },
  3: { label: "Fault", ...TOKENS.fault },
  4: { label: "Down", ...TOKENS.down },
  6: { label: "Die setup", ...TOKENS.dieSetup },
};

/** Unknown codes draw like Offline (the screen's default is black), labeled with the raw code. */
export function statusStyle(status: number): { label: string; color: string; ink: string } {
  return STATUS[status] ?? { label: `Estado ${status}`, ...TOKENS.offline };
}

/** Short mode labels as the screen's badge shows them (PO, M, SA, A). */
const MODE: Record<number, string> = { 0: "PO", 1: "M", 2: "SA", 3: "A" };

export function modeLabel(mode: number): string {
  return MODE[mode] ?? `M${mode}`;
}

/** Full mode names as the detail panel shows them. */
const MODE_NAME: Record<number, string> = {
  0: "Pumps Off",
  1: "Manual",
  2: "Semi-Auto",
  3: "Auto",
};

export function modeName(mode: number): string {
  return MODE_NAME[mode] ?? `Modo ${mode}`;
}

/** Status codes in display order, for the legend. */
export const STATUS_CODES = [1, 2, 3, 4, 6, 0] as const;
