import { AISLES, MACHINES, type Point } from "./layout";

/**
 * Where people (decoration) can walk and stop, in pixels of the render. People use the green
 * aisles plus these floor walkways between machine rows/columns; forklifts use only AISLES.
 */
export const WALKWAYS: [Point, Point][] = [
  ...AISLES,
  [{ x: 240, y: 617 }, { x: 1380, y: 617 }], // between machine rows 3 and 4
  [{ x: 140, y: 962 }, { x: 1200, y: 962 }], // between row 5 and the bottom aisle
  [{ x: 250, y: 458 }, { x: 320, y: 458 }], // from the middle aisle toward fusion
  // between the columns of rows 3-4
  ...[665, 810, 965].map((x): [Point, Point] => [{ x, y: 458 }, { x, y: 775 }]),
  // between the columns of row 5
  ...[312, 478, 645, 809, 1000].map((x): [Point, Point] => [{ x, y: 775 }, { x, y: 962 }]),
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
  s(595, 215, "oficina", [15, 30]),
  s(595, 262, "oficina", [15, 30]),
  s(930, 240, "inventario", [8, 18]),
  s(1105, 245, "lab ingeniería", [8, 20]),
  s(250, 222, "tool room", [6, 14]),
  s(440, 232, "soldadura laser", [6, 14]),
  s(200, 420, "fusion central", [6, 15]),
  s(200, 560, "fusion central", [6, 15]),
  s(125, 700, "fusion central", [6, 15]),
  s(275, 710, "lab fusion", [8, 18]),
  s(1260, 840, "almacén", [5, 12]),
  s(1310, 1135, "almacén", [5, 12]),
  s(1190, 400, "vibrado", [5, 12]),
  // beside each machine (operator position, inside its outline)
  ...MACHINES.map((m) => s(m.x + 48, m.y + 22, m.id, [6, 16])),
];

export type ZoneKind = "QUARANTINE" | "STORAGE";

/** Areas whose crate count is shown. Counts come from the SIMULATION, not from Atlas. */
export const ZONES: (Point & { id: string; kind: ZoneKind })[] = [
  { id: "Q1", kind: "QUARANTINE", x: 1059, y: 690 },
  { id: "Q2", kind: "QUARANTINE", x: 1295, y: 935 },
  { id: "A1", kind: "STORAGE", x: 1274, y: 843 },
  { id: "A2", kind: "STORAGE", x: 1318, y: 1140 },
];
