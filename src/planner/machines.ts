/**
 * Machines the planner can program: every die cast machine on the floor (the 36 named on the map,
 * src/plant-map/machine-names.ts) plus DCM 47, which runs and is on Symphony but has no slot on the
 * map. Sorted by number. Pure: client-safe.
 */
import { MACHINE_NAMES } from "../plant-map/machine-names";

const number = (name: string) => Number(/\d+/.exec(name)?.[0] ?? 0);

export const PLANNER_MACHINES: string[] = [
  ...new Set([...Object.values(MACHINE_NAMES).map((m) => m.name), "DCM 47"]),
].sort((a, b) => number(a) - number(b));

/** Monitoring serial → planner machine ("DCM51" → "DCM 51"); DCM 47 has no slot on the map. */
export const SER_TO_MACHINE = new Map<string, string>([
  ...Object.values(MACHINE_NAMES).flatMap((m) =>
    m.ser ? [[m.ser, m.name] as [string, string]] : [],
  ),
  ["DCM47", "DCM 47"],
]);
