/**
 * The machine universe for plant totals: EVERY machine Symphony reports, whether or not it is
 * drawn on the map. Being on the render is a display matter; a productive machine is never left
 * out of a total for not having a slot (DCM 47: 843,977 shots in the Stoppage Report since
 * 2023-10, no slot on the map). Pure: client-safe.
 */
import { MACHINE_NAMES } from "@/plant-map/machine-names";

export type MachineEntry = {
  ser: string;
  name: string;
  /** Map slot (M01…), null = Symphony reports it but it is not drawn on the map. */
  slot: string | null;
  /** Symphony's second "DCM 51" entry (DA6005): offline, never any data. Kept, but flagged. */
  duplicateOf: string | null;
};

const SLOT_BY_SER = new Map(
  Object.entries(MACHINE_NAMES).flatMap(([slot, m]) => (m.ser ? [[m.ser, slot] as const] : [])),
);

/** Known duplicate entries on the die cast screen (serial → the live machine it duplicates). */
const DUPLICATES: Record<string, string> = { DA6005: "DCM51" };

/** Machines on the floor (named on the map) that Symphony does not report: no capture at all. */
export const NOT_CAPTURED = Object.values(MACHINE_NAMES)
  .filter((m) => !m.ser)
  .map((m) => m.name);

export function machineUniverse(reported: { ser: string; name: string }[]): MachineEntry[] {
  const seen = new Map<string, MachineEntry>();
  for (const m of reported) {
    if (seen.has(m.ser)) continue;
    seen.set(m.ser, {
      ser: m.ser,
      name: m.name,
      slot: SLOT_BY_SER.get(m.ser) ?? null,
      duplicateOf: DUPLICATES[m.ser] ?? null,
    });
  }
  return [...seen.values()].sort(
    (a, b) =>
      Number(/\d+/.exec(a.name)?.[0]) - Number(/\d+/.exec(b.name)?.[0]) ||
      a.ser.localeCompare(b.ser),
  );
}
