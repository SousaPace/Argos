import { MACHINES, type MachineSlot } from "./layout";

/**
 * PHASE 1 (provisional, decided 2026-10-21): ATLAS does not know which physical machine runs each
 * process yet. Every process gets ONE machine of the map, spread over the floor in process-code
 * order, so all loads of a process sit together and routes draw consistently. It is NOT the real
 * location: the screen says so. Phase 2 replaces this with a configured process → machine table.
 */
export function provisionalMachines(processCodes: readonly string[]): Map<string, MachineSlot> {
  const codes = [...new Set(processCodes)].sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  const out = new Map<string, MachineSlot>();
  codes.forEach((code, i) => {
    // More processes than machines: they share (wrap around) rather than vanish.
    const slot =
      codes.length <= MACHINES.length
        ? Math.floor((i * MACHINES.length) / codes.length)
        : i % MACHINES.length;
    out.set(code, MACHINES[slot]);
  });
  return out;
}
