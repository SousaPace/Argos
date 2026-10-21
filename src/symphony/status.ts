/**
 * Machine status and mode of the die cast monitoring screen (http://<host>:8080, "Symphony").
 * Codes, labels and colors copied from that screen's own code (Scripts/Overview/vMachine.js,
 * 2026-10-21) so the map shows exactly what the plant already sees there. Pure: client-safe.
 */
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
};

const STATUS: Record<number, { label: string; color: string; ink: string }> = {
  0: { label: "Offline", color: "#000000", ink: "#ffffff" },
  1: { label: "OK", color: "#0000FF", ink: "#ffffff" },
  2: { label: "Process", color: "#FFFF00", ink: "#000000" },
  3: { label: "Fault", color: "#FF0000", ink: "#ffffff" },
  4: { label: "Down", color: "#FF8000", ink: "#000000" },
  6: { label: "Die setup", color: "#800080", ink: "#ffffff" },
};

/** Unknown codes draw like the screen's default (black), labeled with the raw code. */
export function statusStyle(status: number): { label: string; color: string; ink: string } {
  return STATUS[status] ?? { label: `Estado ${status}`, color: "#000000", ink: "#ffffff" };
}

/** Short mode labels as the screen's badge shows them (PO, M, SA, A). */
const MODE: Record<number, string> = { 0: "PO", 1: "M", 2: "SA", 3: "A" };

export function modeLabel(mode: number): string {
  return MODE[mode] ?? `M${mode}`;
}

/** Status codes in display order, for the legend. */
export const STATUS_CODES = [1, 2, 3, 4, 6, 0] as const;
