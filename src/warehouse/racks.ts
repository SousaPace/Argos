/**
 * Finished goods warehouse racks, read from the official layout: every rack piece labeled with
 * letters ("A\nB" … "M"). The plant's rule (2026-11-04): a whole ROW of the plan is one rack, named
 * by its label ("A/B"), and each letter is one side of it. Racks without a label are not part of
 * the warehouse. Pure: client-safe.
 */
import { MAIN_LABEL, getLabel, type Layout, type Path } from "@/editor/layout";
import { aabb, type Box } from "@/editor/render";

export type Rack = {
  /** "A/B", "M". */
  name: string;
  /** "A", "B" (one letter per side). */
  sides: string[];
  /** Area the row of pieces covers. */
  box: Box;
  /** AD areas only: each drawn piece (an area may be several boxes of the plan). */
  parts?: Box[];
};

const LETTERS = /^[A-Z](\s*[\n/]\s*[A-Z])*$/;

export function racksFromLayout(layout: Layout): Rack[] {
  const byName = new Map<string, Rack>();
  for (const i of layout.items) {
    if (!i.piece.startsWith("m-rack")) continue;
    const text = getLabel(i, MAIN_LABEL)?.text.trim().toUpperCase() ?? "";
    if (!LETTERS.test(text)) continue;
    const sides = text.split(/[\n/]/).map((s) => s.trim());
    const name = sides.join("/");
    const b = aabb(i);
    const r = byName.get(name);
    if (r)
      r.box = {
        x0: Math.min(r.box.x0, b.x0),
        y0: Math.min(r.box.y0, b.y0),
        x1: Math.max(r.box.x1, b.x1),
        y1: Math.max(r.box.y1, b.y1),
      };
    else byName.set(name, { name, sides, box: b });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ───────────── zones and areas (2026-11-17, the plant's warehouse plan) ─────────────

export type ZoneId =
  | "RACK_WIP"
  | "RACK_FG"
  | "AREA21_FG"
  | "AREA22_RECIBO"
  | "AREA22_FG"
  | "AREA22_EMBARQUE"
  | "AREA23_FG_WIP"
  | "AREA24_PENDIENTE";

export type Zone = {
  id: ZoneId;
  /** As the plant's legend reads. */
  label: string;
  /** The legend's color. */
  color: string;
  /** Kinds of box it is meant for: another kind there is only WARNED about (plant rule). */
  accepts: readonly ("WIP" | "FG")[];
};

const BOTH = ["WIP", "FG"] as const;
export const ZONES: Record<ZoneId, Zone> = {
  RACK_WIP: { id: "RACK_WIP", label: "Racks · WIP", color: "#f97316", accepts: ["WIP"] },
  RACK_FG: { id: "RACK_FG", label: "Racks · FG", color: "#16a34a", accepts: ["FG"] },
  AREA21_FG: { id: "AREA21_FG", label: "Área 21 · FG", color: "#dc2626", accepts: ["FG"] },
  AREA22_RECIBO: {
    id: "AREA22_RECIBO",
    label: "Área 22 · Recibo para ingresar FG y WIP",
    color: "#06b6d4",
    accepts: BOTH,
  },
  AREA22_FG: { id: "AREA22_FG", label: "Área 22 · FG", color: "#db2777", accepts: ["FG"] },
  AREA22_EMBARQUE: {
    id: "AREA22_EMBARQUE",
    label: "Área 22 · Preparación de embarque",
    color: "#1e3a8a",
    accepts: BOTH,
  },
  AREA23_FG_WIP: {
    id: "AREA23_FG_WIP",
    label: "Área 23 · FG y WIP",
    color: "#eab308",
    accepts: BOTH,
  },
  AREA24_PENDIENTE: {
    id: "AREA24_PENDIENTE",
    label: "Área 24 · Material pendiente de ubicar",
    color: "#9333ea",
    accepts: BOTH,
  },
};

/** Lettered rack sides: A–E are WIP, F–M finished goods (plant, 2026-11-17). */
const LAST_WIP_SIDE = "E";

/** "AD 22\nRECIBO" / "ad22 recibo" → "AD22 RECIBO"; null when it is not an AD name. */
export function areaName(text: string): string | null {
  const m = /^AD\s*(\d+)\s*([\s\S]*)$/.exec(text.trim().toUpperCase());
  if (!m) return null;
  const rest = m[2].replace(/\s+/g, " ").trim();
  return rest ? `AD${m[1]} ${rest}` : `AD${m[1]}`;
}

/** A warehouse place that is an AD area (no sides, no numbered positions), by its name. */
export const isArea = (rack: string) => /^AD\d/.test(rack);

/** Zone of an AD area by its name; null = an AD 22 not yet told which of its three uses it is. */
export function areaZone(name: string): Zone | null {
  if (/^AD2[01]\b/.test(name)) return ZONES.AREA21_FG; // AD20 is part of Área 21 (plant, 2026-11-17)
  if (/^AD22 RECIBO/.test(name)) return ZONES.AREA22_RECIBO;
  if (/^AD22 FG/.test(name)) return ZONES.AREA22_FG;
  if (/^AD22 EMBARQUE/.test(name)) return ZONES.AREA22_EMBARQUE;
  if (/^AD23\b/.test(name)) return ZONES.AREA23_FG_WIP;
  if (/^AD24\b/.test(name)) return ZONES.AREA24_PENDIENTE;
  return null;
}

/** Zone of a place: a lettered rack side, or an AD area. */
export function zoneOf(rack: string, side: string): Zone | null {
  if (isArea(rack)) return areaZone(rack);
  if (!/^[A-Z]$/.test(side)) return null;
  return side <= LAST_WIP_SIDE ? ZONES.RACK_WIP : ZONES.RACK_FG;
}

/** "FG en zona Racks · WIP" when a box sits where its kind does not belong (only a warning). */
export function misplaced(b: { kind: "WIP" | "FG"; rack: string; side: string }): string | null {
  const z = zoneOf(b.rack, b.side);
  return z && !z.accepts.includes(b.kind) ? `${b.kind} en zona ${z.label}` : null;
}

/**
 * The AD areas of the official layout: racks labeled "AD20" / "AD21" and buildings named
 * "AD 22 …" / "AD 23" / "AD 24". Pieces with the same name are one area. Each is a place with a
 * single "side" (its own name) and no numbered positions; its capacity is not known yet.
 */
export function areasFromLayout(layout: Layout): Rack[] {
  const byName = new Map<string, Rack>();
  const add = (name: string, b: Box) => {
    const r = byName.get(name);
    if (r) {
      r.parts!.push(b);
      r.box = {
        x0: Math.min(r.box.x0, b.x0),
        y0: Math.min(r.box.y0, b.y0),
        x1: Math.max(r.box.x1, b.x1),
        y1: Math.max(r.box.y1, b.y1),
      };
    } else byName.set(name, { name, sides: [name], box: b, parts: [b] });
  };
  for (const i of layout.items) {
    if (!i.piece.startsWith("m-rack")) continue;
    const name = areaName(getLabel(i, MAIN_LABEL)?.text ?? "");
    if (name) add(name, aabb(i));
  }
  for (const p of layout.paths as Path[]) {
    if (p.kind !== "building" || !p.name) continue;
    const name = areaName(p.name);
    if (!name) continue;
    const xs = p.points.map((q) => q.x);
    const ys = p.points.map((q) => q.y);
    add(name, {
      x0: Math.min(...xs),
      y0: Math.min(...ys),
      x1: Math.max(...xs),
      y1: Math.max(...ys),
    });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Numbered positions on each side of a rack row (A1 … A30), per the plant (2026-11-04). */
export const RACK_POSITIONS = 30;
/** Boxes that fit in one position (A1 holds up to 6), per the plant (2026-11-04). */
export const BOXES_PER_POSITION = 6;
/** One side holds RACK_POSITIONS × BOXES_PER_POSITION = 180 boxes. */
export const SIDE_CAPACITY = RACK_POSITIONS * BOXES_PER_POSITION;

/** A box as the map and the capture screen see it. */
export type WarehouseBox = {
  id: number;
  kind: "WIP" | "FG";
  /** null = not known when captured (the box is incomplete). Same for every nullable field. */
  partNumber: string | null;
  wipStepCode: string | null;
  wipStepSeq: number | null;
  rack: string;
  side: string;
  /** 1 … RACK_POSITIONS within the side. */
  position: number | null;
  /** Pieces in the box. */
  pieces: number | null;
  addedOn: string | null;
  shopOrder: string | null;
  shopOrderDate: string | null;
};

/** Shown for a box whose part number is not known. */
export const UNKNOWN_PART = "(sin número de pieza)";

/**
 * Data left empty at capture: a box with any of these is INCOMPLETE. The shop order and its date
 * are not counted (2026-11-11: the plant does not require them for now).
 */
export function missingFields(b: WarehouseBox): string[] {
  const out: string[] = [];
  if (!b.partNumber) out.push("número de pieza");
  if (b.kind === "WIP" && !b.wipStepCode) out.push("paso de WIP");
  if (!b.position && !isArea(b.rack)) out.push("posición");
  if (!b.pieces) out.push("piezas por caja");
  if (!b.addedOn) out.push("fecha añadida");
  return out;
}

export type RackSummary = {
  total: number;
  /** Boxes the rack holds when full (180 per side). */
  capacity: number;
  fg: number;
  wip: number;
  /** Boxes with data still missing. */
  incomplete: number;
  /** Boxes per side, in the rack's side order. */
  bySide: {
    side: string;
    total: number;
    capacity: number;
    /** Positions holding BOXES_PER_POSITION boxes already. */
    fullPositions: number[];
    parts: { partNumber: string; fg: number; wip: number }[];
  }[];
};

/** Counts per rack, per side and per part number. */
export function summarize(rack: Rack, boxes: WarehouseBox[]): RackSummary {
  const mine = boxes.filter((b) => b.rack === rack.name);
  return {
    total: mine.length,
    capacity: rack.sides.length * SIDE_CAPACITY,
    fg: mine.filter((b) => b.kind === "FG").length,
    wip: mine.filter((b) => b.kind === "WIP").length,
    incomplete: mine.filter((b) => missingFields(b).length > 0).length,
    bySide: rack.sides.map((side) => {
      const here = mine.filter((b) => b.side === side);
      const parts = new Map<string, { partNumber: string; fg: number; wip: number }>();
      for (const b of here) {
        const key = b.partNumber ?? UNKNOWN_PART;
        const p = parts.get(key) ?? { partNumber: key, fg: 0, wip: 0 };
        if (b.kind === "FG") p.fg++;
        else p.wip++;
        parts.set(key, p);
      }
      const perPosition = new Map<number, number>();
      for (const b of here)
        if (b.position) perPosition.set(b.position, (perPosition.get(b.position) ?? 0) + 1);
      return {
        side,
        total: here.length,
        capacity: SIDE_CAPACITY,
        fullPositions: [...perPosition.entries()]
          .filter(([, n]) => n >= BOXES_PER_POSITION)
          .map(([p]) => p)
          .sort((a, b) => a - b),
        parts: [...parts.values()].sort((a, b) => b.fg + b.wip - (a.fg + a.wip)),
      };
    }),
  };
}
