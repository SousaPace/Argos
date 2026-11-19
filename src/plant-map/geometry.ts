/**
 * What the live map needs from a plan: where the machines are (to paint their Symphony status) and
 * the geometry the forklift / people SIMULATION moves on. Either from the official layout drawn in
 * the editor, or from the old render (fallback while no layout was saved). Pure: client-safe.
 */
import { MAIN_LABEL, getLabel, type Item, type Layout } from "@/editor/layout";
import { aabb, type Box } from "@/editor/render";
import { AISLES, MACHINES, PLANT_IMAGE, type Point } from "./layout";
import { MACHINE_NAMES } from "./machine-names";
import { FUSION_DOCK, SPOTS, WALKWAYS, ZONES, type Spot, type ZoneKind } from "./walkways";

export type Segment = [Point, Point];
export type Zone = Point & { id: string; kind: ZoneKind };

export type SimGeometry = {
  /** Area the people may walk in. */
  width: number;
  height: number;
  /** Forklift lanes: one connected network. */
  aisles: Segment[];
  /** Where people walk: one connected network. */
  walkways: Segment[];
  /** Segments of `walkways` on the green walkway: people keep to them when they can. */
  greenWalkways: Set<Segment>;
  machines: Point[];
  zones: Zone[];
  spots: Spot[];
  fusionDock: Point;
};

/** The old render's geometry (measured on /plant/layout.webp). */
export const RENDER_GEOMETRY: SimGeometry = {
  width: PLANT_IMAGE.width,
  height: PLANT_IMAGE.height,
  aisles: AISLES,
  walkways: WALKWAYS,
  // the render's green bands are the main aisles
  greenWalkways: new Set(AISLES),
  machines: MACHINES,
  zones: ZONES,
  spots: SPOTS,
  fusionDock: FUSION_DOCK,
};

/** A die cast machine placed on the layout: an item whose label is "DCM <n>". */
export type LayoutMachine = {
  /** The item's id (stable across saves). */
  id: string;
  /** "DCM 43", as Symphony names it. */
  name: string;
  /**
   * Symphony serial known for that name (MACHINE_NAMES: e.g. DCM 3 is DA6009), null when the plant
   * said Symphony does not report it (DCM 32, 33, 36), undefined = match Symphony by name.
   */
  ser: string | null | undefined;
  box: Box;
} & Point;

const DCM = /^DCM\s*(\d+)$/i;
const SER_BY_NAME = new Map(Object.values(MACHINE_NAMES).map((m) => [m.name, m.ser]));

export function layoutMachines(layout: Layout): LayoutMachine[] {
  return layout.items.flatMap((i) => {
    const first = getLabel(i, MAIN_LABEL)?.text.split("\n")[0].trim() ?? "";
    const n = DCM.exec(first)?.[1];
    if (!n) return [];
    const name = `DCM ${Number(n)}`;
    const box = aabb(i);
    return [
      {
        id: i.id,
        name,
        ser: SER_BY_NAME.has(name) ? SER_BY_NAME.get(name) : undefined,
        box,
        x: (box.x0 + box.x1) / 2,
        y: (box.y0 + box.y1) / 2,
      },
    ];
  });
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function project(p: Point, [a, b]: Segment): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: Math.round(a.x + t * dx), y: Math.round(a.y + t * dy) };
}

function crosses([p, p2]: Segment, [q, q2]: Segment): boolean {
  const r = { x: p2.x - p.x, y: p2.y - p.y };
  const s = { x: q2.x - q.x, y: q2.y - q.y };
  const den = r.x * s.y - r.y * s.x;
  if (den === 0) return false;
  const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / den;
  const u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

const touches = (a: Segment, b: Segment) =>
  crosses(a, b) ||
  [...a.map((e) => [e, b] as const), ...b.map((e) => [e, a] as const)].some(
    ([e, s]) => dist(e, project(e, s)) < 1,
  );

/** Segments of every path of these kinds (consecutive points). */
function segmentsOf(layout: Layout, kinds: string[]): Segment[] {
  return layout.paths
    .filter((p) => kinds.includes(p.kind))
    .flatMap((p) => p.points.slice(1).map((q, k): Segment => [p.points[k], q]));
}

/**
 * Lanes drawn by hand often stop a few pixels short of the lane they meet. An end within `tol` of
 * another segment (and not already on one) is moved onto it, so the network is connected there.
 */
export function weld(segs: Segment[], tol: number): Segment[] {
  return segs.map(
    (s, i) =>
      s.map((e) => {
        let best: Point | null = null;
        for (let j = 0; j < segs.length; j++) {
          if (j === i) continue;
          const q = project(e, segs[j]);
          const d = dist(e, q);
          if (d < 1) return e; // already joined
          if (d <= tol && (!best || d < dist(e, best))) best = q;
        }
        return best ?? e;
      }) as Segment,
  );
}

/** The biggest group of segments that touch each other (a route can only use one network). */
export function largestNetwork(segs: Segment[]): Segment[] {
  const parent = segs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++)
      if (touches(segs[i], segs[j])) parent[find(i)] = find(j);
  const size = new Map<number, number>();
  segs.forEach((_, i) => size.set(find(i), (size.get(find(i)) ?? 0) + 1));
  const [root] = [...size.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  return segs.filter((_, i) => find(i) === root);
}

/** How close a lane end must be to another lane to count as joined. */
const WELD_TOLERANCE = 40;

const pointOf = (p: Point): Point => ({ x: p.x, y: p.y });

const center = (i: Item): Point => {
  const b = aabb(i);
  return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
};

/** Simulation geometry from the official layout; null when it has no lanes to drive on. */
export function geometryFromLayout(layout: Layout): SimGeometry | null {
  const forklift = largestNetwork(weld(segmentsOf(layout, ["forklift"]), WELD_TOLERANCE));
  const green = segmentsOf(layout, ["walk"]);
  const welded = weld([...green, ...segmentsOf(layout, ["forklift"])], WELD_TOLERANCE);
  const greenWalkways = new Set(welded.slice(0, green.length));
  const walk = largestNetwork(welded);
  const aisles = forklift.length ? forklift : walk;
  if (!aisles.length) return null;
  const machines = layoutMachines(layout);
  const zones: Zone[] = [];
  for (const i of layout.items) {
    const b = aabb(i);
    const at = (fy: number) => ({ x: (b.x0 + b.x1) / 2, y: b.y0 + (b.y1 - b.y0) * fy });
    const quarantine = i.piece.includes("cuarentena");
    const storage = i.piece.includes("almacen");
    // "almacén + cuarentena" is one piece: storage on its upper part, quarantine on the lower one
    if (storage)
      zones.push({ id: `A${zones.length + 1}`, kind: "STORAGE", ...at(quarantine ? 0.3 : 0.5) });
    if (quarantine)
      zones.push({ id: `Q${zones.length + 1}`, kind: "QUARANTINE", ...at(storage ? 0.75 : 0.5) });
  }
  const areaSpots = layout.items.flatMap((i): Spot[] => {
    const label = getLabel(i, MAIN_LABEL)?.text.split("\n")[0].trim() ?? "";
    if (!label || DCM.test(label)) return [];
    return [{ ...center(i), label: label.toLowerCase(), dwell: [6, 16] }];
  });
  // beside each machine (operator position, inside its outline)
  const operatorSpots = machines.map((m): Spot => ({
    x: m.x + (m.box.x1 - m.box.x0) * 0.37,
    y: m.y + (m.box.y1 - m.box.y0) * 0.19,
    label: m.name,
    dwell: [6, 16],
  }));
  const fusion = layout.items.find((i) => i.piece.startsWith("fusion-central"));
  return {
    width: layout.width,
    height: layout.height,
    aisles,
    walkways: walk.length ? walk : aisles,
    greenWalkways,
    machines,
    // a trip ends at a storage zone: without any, the first machine stands in for it
    zones: zones.some((z) => z.kind === "STORAGE")
      ? zones
      : [...zones, { kind: "STORAGE", ...pointOf(machines[0] ?? aisles[0][0]), id: "A1" }],
    spots: [...areaSpots, ...operatorSpots],
    fusionDock: fusion ? center(fusion) : pointOf(machines[0] ?? aisles[0][0]),
  };
}

/** Box around everything drawn (pieces and paths) plus a margin: what the map shows. */
export function contentBounds(layout: Layout, margin = 40): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const i of layout.items) {
    const b = aabb(i);
    xs.push(b.x0, b.x1);
    ys.push(b.y0, b.y1);
  }
  for (const p of layout.paths)
    for (const q of p.points) {
      xs.push(q.x);
      ys.push(q.y);
    }
  if (!xs.length) return { x0: 0, y0: 0, x1: layout.width, y1: layout.height };
  return {
    x0: Math.min(...xs) - margin,
    y0: Math.min(...ys) - margin,
    x1: Math.max(...xs) + margin,
    y1: Math.max(...ys) + margin,
  };
}
