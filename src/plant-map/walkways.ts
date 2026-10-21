import { AISLES, MACHINES, type Point } from "./layout";

/**
 * Where people (decoration) can walk and stop, in pixels of the render. People use the green
 * aisles plus these floor walkways between machine rows/columns; forklifts use only AISLES.
 */
export const WALKWAYS: [Point, Point][] = [
  ...AISLES,
  [{ x: 205, y: 621 }, { x: 1250, y: 621 }], // between machine rows 3 and 4
  [{ x: 80, y: 925 }, { x: 1040, y: 925 }], // between row 5 and the bottom aisle
  [{ x: 215, y: 470 }, { x: 271, y: 470 }], // from the middle aisle toward fusion
  // between the columns of rows 3-4
  ...[600, 731, 866, 1016].map((x): [Point, Point] => [{ x, y: 470 }, { x, y: 763 }]),
  // between the columns of row 5
  ...[290, 595, 733, 877].map((x): [Point, Point] => [{ x, y: 763 }, { x, y: 925 }]),
];

export type Spot = Point & { label: string; dwell: [number, number] };

const s = (x: number, y: number, label: string, dwell: [number, number]): Spot => ({
  x,
  y,
  label,
  dwell,
});

/** Places people walk to and stay a while (dwell in seconds, min-max). */
export const SPOTS: Spot[] = [
  s(527, 225, "oficina", [15, 30]),
  s(527, 277, "oficina", [15, 30]),
  s(849, 246, "inventario", [8, 18]),
  s(1020, 251, "lab ingeniería", [8, 20]),
  s(220, 222, "tool room", [6, 14]),
  s(363, 280, "soldadura laser", [6, 14]),
  s(180, 340, "fusion central", [6, 15]),
  s(180, 560, "fusion central", [6, 15]),
  s(113, 700, "fusion central", [6, 15]),
  s(243, 700, "lab fusion", [8, 18]),
  s(1143, 832, "almacén", [5, 12]),
  s(1150, 1040, "almacén", [5, 12]),
  s(1103, 410, "vibrado", [5, 12]),
  // beside each machine (operator position, inside its outline)
  ...MACHINES.map((m) => s(m.x + 42, m.y + 18, m.id, [6, 16])),
];

export type ZoneKind = "QUARANTINE" | "STORAGE";

/** Areas whose crate count is shown. Counts come from the SIMULATION, not from Atlas. */
export const ZONES: (Point & { id: string; kind: ZoneKind })[] = [
  { id: "Q1", kind: "QUARANTINE", x: 940, y: 684 },
  { id: "Q2", kind: "QUARANTINE", x: 1164, y: 906 },
  { id: "A1", kind: "STORAGE", x: 1143, y: 832 },
  { id: "A2", kind: "STORAGE", x: 1150, y: 1040 },
];

/** Where forklifts pick up aluminum at fusion central (they stop on the aisle next to it). */
export const FUSION_DOCK: Point = { x: 205, y: 455 };
