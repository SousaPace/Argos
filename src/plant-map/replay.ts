import type { MachineSlot, Point } from "./layout";
import { FUSION_DOCK, ZONES } from "./walkways";

/** One stop of a replayed route, already placed on the map. */
export type JobStop = {
  label: string; // process code, "Fusión" or "Almacén"
  at: Point;
  kind: "FUSION" | "MACHINE" | "STORAGE";
  zone?: number; // index in ZONES for storage stops
};

/** A replayed load: fusion → its route's machines → storage. */
export type SimJob = { load: string; stops: JobStop[] };

/**
 * Turns real Atlas routes into forklift jobs for the animation: pick up aluminum at fusion, visit
 * the machine of each process in route order, finish at a storage zone (alternating). Consecutive
 * steps on the same machine are one stop; processes without a machine are skipped. Pure: the
 * animation never writes anything back.
 */
export function buildReplayJobs(
  routes: { display: string; processCodes: string[] }[],
  machineOf: (processCode: string) => MachineSlot | null,
): SimJob[] {
  const storage = ZONES.flatMap((z, i) => (z.kind === "STORAGE" ? [i] : []));
  return routes.map((r, n) => {
    const stops: JobStop[] = [{ label: "Fusión", at: FUSION_DOCK, kind: "FUSION" }];
    for (const code of r.processCodes) {
      const m = machineOf(code);
      if (!m) continue;
      const last = stops[stops.length - 1];
      if (last.kind === "MACHINE" && last.at.x === m.x && last.at.y === m.y) continue;
      stops.push({ label: code, at: m, kind: "MACHINE" });
    }
    if (storage.length) {
      const zone = storage[n % storage.length];
      stops.push({ label: "Almacén", at: ZONES[zone], kind: "STORAGE", zone });
    }
    return { load: r.display, stops };
  });
}
