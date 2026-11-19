/**
 * Where each step of an Atlas route happens on the official plan (2026-11-17), so the map can draw
 * the path a part follows. Only CONFIRMED rules (the plant, or the ERP operation catalog
 * mt1350_operations.csv); anything else stays "pendiente" instead of being guessed:
 * - 42H{ton}{nn} "… TON DC MACH #nn" (ERP) → the die cast machine (the map uses the DCM the part
 *   is running on now; the route's own DCM is told apart);
 * - 42CM000 CENTRAL MELT (ERP) → Fusión central;
 * - 42T44 / 42T66 / 42T88 Techmire (ERP, zinc) → the ZINC area;
 * - 42SF SAND/FILE (plant) → the finishing tables;
 * - 42SH000 SHIP (FINISH) (plant, 2026-11-17) → arrival at the warehouse (the racks block);
 * - 42TR000 TRIM and 42TR901 HAND BREAK (plant, 2026-11-18) → the die cast machine itself: each
 *   DCM has its own trim press, so both happen where the part is cast;
 * - 42VB* VIBRATORY (plant, 2026-11-18) → the vibrado area (the plan's "vibrado" piece);
 * - 42RB* ROTOBLAST (plant, 2026-11-18: rotoblast is granalla) → GRANALLA (the plan has two; either
 *   one is right, the first is drawn);
 * - 42OS outside service (ERP: OS PAINT, OS PLATING…) → the truck (plant, 2026-11-18);
 * - 42IN000 INSPECT right after a 42OS step → Inspección recibo (plant, 2026-11-18: the "material
 *   pintado" + "material sin pintar" areas together); any other 42IN000 stays pending; 42OT999 "System Generated Inventory" → no place;
 * - a code whose machine is on the plan by name (42CN125 → CN125, 42TE013 "LEAK TEST LT013" → LT013).
 * Still to be told by the plant: inspect (not after an outside service) and the rest of
 * department 120. Pure: client-safe.
 */
import type { PartRouteStep } from "@/atlas/part-route";

export type StepPlace =
  /** A place of the plan: `key` is its normalized label (see placeKey). */
  | { kind: "place"; key: string; label: string }
  /** Casting: the route names DCM `dcm`; the map puts it on the machine running the part. */
  | { kind: "cast"; dcm: string; label: string }
  /** Trim: on the trim press of the die cast machine running the part. */
  | { kind: "trim"; label: string }
  /** The finishing tables (no single label: the group of "Mesa con piezas"). */
  | { kind: "finishing"; label: string }
  /** Arrival at the warehouse: the block of lettered racks (A/B … M). */
  | { kind: "warehouse"; label: string }
  /** Outside service: the trucks at the dock. */
  | { kind: "outside"; label: string }
  /** Inspección recibo: an inspection right after an outside service. */
  | { kind: "receiving"; label: string }
  | { kind: "none"; label: string }
  /** The machine has a name but is not drawn on the plan. */
  | { kind: "missing"; label: string }
  /** Known WHAT it is, not yet WHERE (waiting for the plant). */
  | { kind: "pending"; label: string };

/** "DCM 11", "CN 125\n" → "DCM11", "CN125": how plan labels are compared. */
export const placeKey = (text: string) => text.toUpperCase().replace(/\s+/g, "");

/** The vibrado area: the plan's "vibrado" piece (it has no label). */
export const VIBRADO_PIECE = "vibrado";
export const VIBRADO_KEY = "VIBRADO";
/** The trucks at the dock: where an outside service goes. */
export const TRUCK_PIECE = "camion";
/** Inspección recibo = these two areas of the plan together (placeKey of their names). */
export const RECEIVING_KEYS = ["MATERIALPINTADO", "MATERIALSINPINTAR"];

/** Names the ERP gives to codes Atlas has without one. */
const ERP_NAMES: Record<string, string> = {
  CM: "central melt",
  TR: "trim",
};

/** Work centers that are single machines named by their number (CN125, MC138, LA005…). */
const MACHINE_FAMILIES = /^(CN|MC|LA|DT|DR|DL|DD|TA|PP|RM|BR|ML|MA)\d{3}$/;

const isOutside = (step: PartRouteStep) => /^(42)?OS/.test(step.processCode.trim().toUpperCase());

/**
 * Where a route step happens; `labels` = every normalized label of the official plan, `prev` = the
 * step before it in the route (an inspection is Inspección recibo only right after an outside
 * service).
 */
export function stepPlace(
  step: PartRouteStep,
  labels: Set<string>,
  prev: PartRouteStep | null = null,
): StepPlace {
  const code = step.processCode.trim().toUpperCase();
  const rest = code.replace(/^42/, "");
  const cast = /^H(\d{2})(\d{2})$/.exec(rest);
  if (cast) {
    const dcm = `DCM ${Number(cast[2])}`;
    return { kind: "cast", dcm, label: dcm };
  }
  if (rest === "CM000") return { kind: "place", key: "FUSIONCENTRAL", label: "Fusión central" };
  if (/^T(44|66|88)\d{2}$/.test(rest)) return { kind: "place", key: "ZINC", label: "Zinc" };
  if (rest === "TR000") return { kind: "trim", label: "Trim (troqueladora de la DCM)" };
  if (rest === "TR901") return { kind: "trim", label: "Hand break (en la DCM)" };
  if (rest === "IN000" && prev && isOutside(prev))
    return { kind: "receiving", label: "Inspección recibo" };
  if (/^RB/.test(rest)) return { kind: "place", key: "GRANALLA", label: "Granalla" };
  if (/^VB/.test(rest)) return { kind: "place", key: VIBRADO_KEY, label: "Vibrado" };
  if (/^SF/.test(rest)) return { kind: "finishing", label: "Mesas de acabado" };
  if (/^SH/.test(rest)) return { kind: "warehouse", label: "Llegada al almacén" };
  if (/^OS/.test(rest)) return { kind: "outside", label: "Camión (servicio externo)" };
  if (rest === "OT999") return { kind: "none", label: "Inventario del sistema (no es un lugar)" };

  // a machine named on the plan: by its code, or by the name in the step ("LEAK TEST LT013")
  if (labels.has(rest)) return { kind: "place", key: rest, label: rest };
  const named = /\b([A-Z]{2}\d{3})\b/.exec(step.processName?.toUpperCase() ?? "")?.[1];
  if (named && labels.has(named)) return { kind: "place", key: named, label: named };
  if (MACHINE_FAMILIES.test(rest) && !rest.endsWith("000"))
    return { kind: "missing", label: `${rest} no está en el plano` };

  const what = step.processName ?? ERP_NAMES[rest.slice(0, 2)] ?? rest;
  return { kind: "pending", label: `${what.toLowerCase()}: lugar por confirmar` };
}
