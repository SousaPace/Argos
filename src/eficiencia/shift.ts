/**
 * Efficiency of the finishing tables (mesas de acabado) for the shift that is running, as the
 * separate Eficiencia app publishes it (GET {EFICIENCIA_URL}/api/turno-actual, contract version 1,
 * agreed 2026-11-05). Argos only SHOWS it: the numbers come already computed with the plant's rules
 * there, they are not recalculated here. The map shows the shift's overall figure; a click on it
 * opens each mesa's figure and running part (contract `mesas[]`, 2026-11-18). The rest of the
 * detail (rate, hour by hour, downtime) is not in the contract and lives in Eficiencia's own board.
 * Pure: client-safe.
 */
import { MAIN_LABEL, getLabel, type Layout } from "@/editor/layout";
import { aabb, type Box } from "@/editor/render";

export type EfficiencyLevel = "high" | "mid" | "low";

/** One finishing table (mesa) in the running shift, as Eficiencia publishes it. */
export type MesaEfficiency = {
  id: number;
  name: string;
  /** Fraction; null = no hour captured for this mesa yet. */
  efficiency: number | null;
  real: number;
  goal: number;
  level: EfficiencyLevel | null;
  /**
   * Part the mesa is running now: the one Eficiencia's board marks "Corriendo" (added to v1 on
   * 2026-11-18). null = no plan, all complete, waiting for staff, or an older Eficiencia.
   */
  runningPart: string | null;
};

export type ShiftEfficiency = {
  date: string;
  shiftLabel: string;
  shiftRange: string;
  /** false between shifts: the figure is the last shift worked. */
  running: boolean;
  /** Fraction (0.873 = 87.3 %); null = no hour captured yet ("—", never 0 %). */
  efficiency: number | null;
  real: number;
  goal: number;
  level: EfficiencyLevel | null;
  /** Each mesa, in Eficiencia's order (malformed entries are left out). */
  mesas: MesaEfficiency[];
};

const LEVELS = new Set(["high", "mid", "low"]);

/** The contract's JSON → what the map shows; null when it is not version 1 or not well formed. */
export function parseShift(json: unknown): ShiftEfficiency | null {
  const j = json as Record<string, unknown> | null;
  const t = j?.total as Record<string, unknown> | undefined;
  if (!j || j.version !== 1 || !t) return null;
  const e = t.efficiency;
  if (!(e === null || (typeof e === "number" && Number.isFinite(e)))) return null;
  if (typeof j.shiftLabel !== "string" || typeof j.shiftRange !== "string") return null;
  return {
    date: String(j.date ?? ""),
    shiftLabel: j.shiftLabel,
    shiftRange: j.shiftRange,
    running: j.running !== false,
    efficiency: e,
    real: Number(t.real ?? 0),
    goal: Number(t.goal ?? 0),
    level: LEVELS.has(String(t.level)) ? (t.level as EfficiencyLevel) : null,
    mesas: (Array.isArray(j.mesas) ? j.mesas : []).flatMap((m): MesaEfficiency[] => {
      const r = m as Record<string, unknown> | null;
      const me = r?.efficiency;
      if (!r || typeof r.name !== "string") return [];
      if (!(me === null || (typeof me === "number" && Number.isFinite(me)))) return [];
      return [
        {
          id: Number(r.id ?? 0),
          name: r.name,
          efficiency: me,
          real: Number(r.real ?? 0),
          goal: Number(r.goal ?? 0),
          level: LEVELS.has(String(r.level)) ? (r.level as EfficiencyLevel) : null,
          runningPart:
            typeof r.runningPart === "string" && r.runningPart.trim() ? r.runningPart.trim() : null,
        },
      ];
    }),
  };
}

/** "87.3 %" (one decimal, as the plant's board shows it) or "—" when nothing is captured yet. */
export function formatEfficiency(e: number | null): string {
  return e === null ? "—" : `${(e * 100).toFixed(1)} %`;
}

/** The plant's colors (< 80 % red, 80–85 % yellow, > 85 % green); gray without a figure. */
export function levelColors(level: EfficiencyLevel | null): { bg: string; ink: string } {
  if (level === "high") return { bg: "#16a34a", ink: "#ffffff" };
  if (level === "mid") return { bg: "#facc15", ink: "#0f1419" };
  if (level === "low") return { bg: "#dc2626", ink: "#ffffff" };
  return { bg: "#e5e7eb", ink: "#0f1419" };
}

/** Softer version for a figure on a light card (like Eficiencia's mesa cards): text + tint. */
export function levelTint(level: EfficiencyLevel | null): { bg: string; ink: string } {
  if (level === "high") return { bg: "#dcfce7", ink: "#15803d" };
  if (level === "mid") return { bg: "#fef9c3", ink: "#a16207" };
  if (level === "low") return { bg: "#fee2e2", ink: "#b91c1c" };
  return { bg: "#f1f5f9", ink: "#64748b" };
}

/** Pieces of the plan that are finishing tables. */
export const TABLE = "m-mesa-piezas";

/**
 * Where the finishing tables are on the plan: the biggest group of "Mesa con piezas" pieces that sit
 * next to each other (the row of mesas between Granalla and the offices). null = none on the plan.
 * Pieces labeled with something else than empty or "MESA …" are left out.
 */
export function tablesArea(layout: Layout, gap = 20): Box | null {
  const boxes = layout.items
    .filter((i) => i.piece === TABLE)
    .filter((i) => {
      const t = getLabel(i, MAIN_LABEL)?.text.trim() ?? "";
      return !t || /^mesa/i.test(t);
    })
    .map(aabb);
  if (!boxes.length) return null;
  const near = (a: Box, b: Box) =>
    a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 && a.y0 - gap <= b.y1 && b.y0 - gap <= a.y1;
  const group = boxes.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++)
      if (near(boxes[i], boxes[j])) group[find(i)] = find(j);
  const size = new Map<number, number>();
  boxes.forEach((_, i) => size.set(find(i), (size.get(find(i)) ?? 0) + 1));
  const [root] = [...size.entries()].sort((a, b) => b[1] - a[1])[0];
  const mine = boxes.filter((_, i) => find(i) === root);
  return {
    x0: Math.min(...mine.map((b) => b.x0)),
    y0: Math.min(...mine.map((b) => b.y0)),
    x1: Math.max(...mine.map((b) => b.x1)),
    y1: Math.max(...mine.map((b) => b.y1)),
  };
}

export const BADGE_HEIGHT = 46;
const BADGE_GAP = 8;

/**
 * Where the efficiency badge goes: right above the tables when that space is free, else below,
 * to the right, to the left, and as a last resort over the top of the tables themselves. "Free" =
 * not over any piece of the layout other than the tables (2026-11-09: with the new arrangement the
 * spot above the tables fell on the machines).
 */
export function badgePlacement(layout: Layout, area: Box): Box {
  const w = Math.max(240, area.x1 - area.x0);
  const h = BADGE_HEIGHT;
  const cx = (area.x0 + area.x1) / 2 - w / 2;
  const cy = (area.y0 + area.y1) / 2 - h / 2;
  const at = (x: number, y: number): Box => ({ x0: x, y0: y, x1: x + w, y1: y + h });
  const candidates = [
    at(cx, area.y0 - h - BADGE_GAP),
    at(cx, area.y1 + BADGE_GAP),
    at(area.x1 + BADGE_GAP, cy),
    at(area.x0 - w - BADGE_GAP, cy),
  ];
  const obstacles = layout.items.filter((i) => i.piece !== TABLE).map(aabb);
  const free = (b: Box) =>
    obstacles.every((o) => o.x1 <= b.x0 || b.x1 <= o.x0 || o.y1 <= b.y0 || b.y1 <= o.y0);
  return candidates.find(free) ?? at(cx, area.y0 + BADGE_GAP);
}
