/**
 * The plant layout drawn in the (temporary) layout editor, /editor. Once saved it is the OFFICIAL
 * plan (data/plant-layout.json) the map will be built from. Units: pixels of the current render
 * (1414 × 1113), so the current map's coordinates seed it directly. Pure: client-safe.
 */
import { AISLES, MACHINES } from "@/plant-map/layout";
import { MACHINE_NAMES } from "@/plant-map/machine-names";
import { WALKWAYS } from "@/plant-map/walkways";

export type Rotation = 0 | 90 | 180 | 270;

export type Piece = {
  id: string;
  label: string;
  kind: "machine" | "area" | "door" | "vehicle";
  src: string;
  /** Default size in layout units. */
  w: number;
  h: number;
  /** Where it sits on the current render (null = piece from the new render). */
  origin: { x: number; y: number } | null;
};

export type Item = {
  id: string;
  /** A palette piece id, or "zebra" for a zebra crossing. */
  piece: string;
  /** Top-left of the UNROTATED box; rotation is around its center. */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: Rotation;
  /** Machine name (e.g. "DCM 43") or area name shown on top; empty = none. */
  label: string;
  /** Only what differs from DEFAULT_LABEL (older layouts have none). */
  labelStyle?: Partial<LabelStyle>;
  /** More labels on the same piece, each with its own text, look and position. */
  extraLabels?: ExtraLabel[];
};

export type ExtraLabel = { id: string; text: string; style?: Partial<LabelStyle> };

export type LabelStyle = {
  /** Text color. */
  color: string;
  /** Background color; null = no background. */
  bg: string | null;
  /** Border color; null = no border. */
  border: string | null;
  /** Dark halo around the letters, to read them without a background. */
  outline: boolean;
  /** Font size in layout units. */
  size: number;
  bold: boolean;
  /** Offset from the default spot (centered on the bottom edge of the piece). */
  dx: number;
  dy: number;
  /** Rotation in degrees, clockwise, around the label's center (independent of the piece's). */
  rot: number;
};

export const DEFAULT_LABEL: LabelStyle = {
  color: "#0f1419",
  bg: "#ffffff",
  border: "#0f1419",
  outline: false,
  size: 13,
  bold: true,
  dx: 0,
  dy: 0,
  rot: 0,
};

export const labelStyle = (i: Item): LabelStyle => ({ ...DEFAULT_LABEL, ...i.labelStyle });

/**
 * Floor bands (walk, forklift) go under the pieces; barriers (wall, cyclone fence) over them.
 * A building is a closed shape drawn point by point, filled with a color, under everything else.
 */
/** "gray" = a plain gray floor path (2026-11-09): drawn only, not part of the walking network. */
/** "yellow" = a thin yellow floor line (2026-11-09), drawn on the floor like the walkways. */
export type PathKind =
  "forklift" | "walk" | "gray" | "yellow" | "wall" | "fence" | "railing" | "building";
export const BARRIERS: readonly PathKind[] = ["wall", "fence", "railing"];

export type Path = {
  id: string;
  kind: PathKind;
  points: { x: number; y: number }[];
  /** Buildings only: fill and wall colors, fill opacity 0–1, name shown in the middle. */
  fill?: string;
  stroke?: string;
  opacity?: number;
  name?: string;
  nameColor?: string;
  nameSize?: number;
  /** Drawn over the pieces (a roof) instead of on the floor under them. */
  above?: boolean;
};

export const BUILDING_DEFAULTS = {
  fill: "#64748b",
  stroke: "#1e293b",
  opacity: 0.85,
  nameColor: "#ffffff",
  nameSize: 22,
};

export type Layout = {
  version: 1;
  /** Snap step of the grid. */
  grid: number;
  width: number;
  height: number;
  items: Item[];
  paths: Path[];
  savedAt?: string;
};

export const ZEBRA = "zebra";
/**
 * Band width of each path kind, in layout units. The plant's convention (2026-10-30): the GREEN band
 * is the safe walkway for pedestrians; forklift lanes are the blue dashed ones.
 */
export const PATH_WIDTH: Record<PathKind, number> = {
  // 30 until 2026-11-09, when the plant asked for it slightly thinner
  walk: 24,
  gray: 24,
  yellow: 3,
  forklift: 10,
  wall: 10,
  fence: 6,
  railing: 6,
  building: 6,
};

export function emptyLayout(): Layout {
  return { version: 1, grid: 10, width: 2400, height: 1600, items: [], paths: [] };
}

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** The current map as an editable starting point: its areas, 36 machines, aisles and crossings. */
export function seedFromCurrentMap(pieces: Piece[]): Layout {
  const layout = emptyLayout();
  const machine = pieces.find((p) => p.id === "maquina")!;
  for (const p of pieces) {
    if (!p.origin || p.kind === "machine") continue;
    layout.items.push({
      id: newId("it"),
      piece: p.id,
      ...p.origin,
      w: p.w,
      h: p.h,
      rot: 0,
      label: "",
    });
  }
  for (const m of MACHINES) {
    layout.items.push({
      id: newId("m"),
      piece: machine.id,
      x: Math.round(m.x - machine.w / 2),
      y: Math.round(m.y - machine.h / 2),
      w: machine.w,
      h: machine.h,
      rot: 0,
      label: MACHINE_NAMES[m.id]?.name ?? m.id,
    });
  }
  // the render's zebra crossings (inner aisle × middle / lower aisles, right aisle × middle)
  for (const [x, y] of [
    [452, 470],
    [452, 763],
    [1250, 470],
  ])
    layout.items.push({
      id: newId("z"),
      piece: ZEBRA,
      x: x - 16,
      y: y - 14,
      w: 32,
      h: 28,
      rot: 0,
      label: "",
    });
  // the render's green bands are the pedestrian safe walkways; its blue paths, the forklift lanes
  for (const [a, b] of AISLES) layout.paths.push({ id: newId("p"), kind: "walk", points: [a, b] });
  const aisle = new Set(AISLES.map(([a, b]) => `${a.x},${a.y},${b.x},${b.y}`));
  for (const [a, b] of WALKWAYS)
    if (!aisle.has(`${a.x},${a.y},${b.x},${b.y}`))
      layout.paths.push({ id: newId("p"), kind: "forklift", points: [a, b] });
  return layout;
}

/** Minimal shape check of a layout read from a file or a request. */
export function isLayout(v: unknown): v is Layout {
  const l = v as Layout;
  return (
    !!l &&
    l.version === 1 &&
    Array.isArray(l.items) &&
    Array.isArray(l.paths) &&
    l.items.every(
      (i) => typeof i.id === "string" && typeof i.piece === "string" && Number.isFinite(i.w),
    ) &&
    l.paths.every((p) => Array.isArray(p.points))
  );
}

/**
 * Adds floor on the left and/or top: the plane always starts at (0, 0), so everything already
 * drawn moves right/down by the same amount and the size grows. Negative amounts are ignored.
 */
export function growLayout(l: Layout, add: { left?: number; top?: number }): Layout {
  const dx = Math.max(0, add.left ?? 0);
  const dy = Math.max(0, add.top ?? 0);
  if (!dx && !dy) return l;
  return {
    ...l,
    width: l.width + dx,
    height: l.height + dy,
    items: l.items.map((i) => ({ ...i, x: i.x + dx, y: i.y + dy })),
    paths: l.paths.map((p) => ({
      ...p,
      points: p.points.map((q) => ({ x: q.x + dx, y: q.y + dy })),
    })),
  };
}

/** Key of the piece's own label (`label` / `labelStyle`); extra labels use their id. */
export const MAIN_LABEL = "main";

export type LabelView = { key: string; text: string; style: LabelStyle };

/** One label of a piece by key (main or an extra label's id). */
export function getLabel(i: Item, key: string): LabelView | undefined {
  if (key === MAIN_LABEL) return { key, text: i.label, style: labelStyle(i) };
  const l = i.extraLabels?.find((x) => x.id === key);
  return l && { key, text: l.text, style: { ...DEFAULT_LABEL, ...l.style } };
}

/** Every label of a piece that has text, main first. */
export function itemLabels(i: Item): LabelView[] {
  return [MAIN_LABEL, ...(i.extraLabels ?? []).map((l) => l.id)]
    .map((k) => getLabel(i, k)!)
    .filter((l) => l.text);
}

/** Changes one label's text and/or look (style null = back to the default look and spot). */
export function patchLabel(
  i: Item,
  key: string,
  patch: { text?: string; style?: Partial<LabelStyle> | null },
): Item {
  const style = (cur: Partial<LabelStyle> | undefined) =>
    patch.style === null ? undefined : patch.style ? { ...cur, ...patch.style } : cur;
  if (key === MAIN_LABEL)
    return { ...i, label: patch.text ?? i.label, labelStyle: style(i.labelStyle) };
  return {
    ...i,
    extraLabels: i.extraLabels?.map((l) =>
      l.id === key ? { ...l, text: patch.text ?? l.text, style: style(l.style) } : l,
    ),
  };
}
