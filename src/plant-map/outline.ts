/**
 * The plant's outline from the walls of the official layout (2026-11-09: inside the walls the
 * live map shows a plain gray floor, outside the gridded one). The outer wall is drawn in pieces
 * with gaps at the doors: starting from the longest wall, each piece is joined to the nearest
 * wall end that lines up with it (same x or same y), until the ring closes. Walls that are not
 * part of the ring (inner walls) are left out. Pure: client-safe.
 */
import type { Layout } from "@/editor/layout";

type Pt = { x: number; y: number };

/** Ends this close on one axis count as lined up (walls are drawn by hand on a grid). */
const ALIGN = 20;
/** The widest door the ring may jump. */
const MAX_GAP = 800;
/**
 * Ends this close join even when they do not line up: a corner drawn a bit off by hand
 * (2026-11-13: (2400, 1890) → (2320, 1935) left the ring open and the whole floor dark).
 */
const NEAR = 120;

const lined = (a: Pt, b: Pt) => Math.abs(a.x - b.x) <= ALIGN || Math.abs(a.y - b.y) <= ALIGN;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The closed outline as a list of points, or null when the walls do not close a ring. */
export function plantOutline(layout: Layout): Pt[] | null {
  const walls = layout.paths
    .filter((p) => p.kind === "wall" && p.points.length >= 2)
    .map((p) => p.points);
  if (!walls.length) return null;
  const length = (ps: Pt[]) => ps.slice(1).reduce((s, p, i) => s + dist(ps[i], p), 0);
  const first = walls.reduce((a, b) => (length(b) > length(a) ? b : a));
  const ring: Pt[] = [...first];
  const left = walls.filter((w) => w !== first);
  for (;;) {
    const end = ring[ring.length - 1];
    // closing back to the start beats any other piece that is farther away
    const close = lined(end, ring[0]) || dist(end, ring[0]) <= NEAR ? dist(end, ring[0]) : Infinity;
    let best: { i: number; reversed: boolean; d: number } | null = null;
    for (const [i, w] of left.entries())
      for (const reversed of [false, true]) {
        const start = reversed ? w[w.length - 1] : w[0];
        const d = dist(end, start);
        const joins = (lined(end, start) && d <= MAX_GAP) || d <= NEAR;
        if (joins && (!best || d < best.d)) best = { i, reversed, d };
      }
    if (best && best.d < close) {
      const [w] = left.splice(best.i, 1);
      const piece = best.reversed ? [...w].reverse() : w;
      // ends near but not lined up (a corner drawn a bit off): extend the last wall until it meets
      // the next one at a right angle, never cut the corner diagonally (2026-11-17: the diagonal
      // left a wedge of outside floor by Material pintado)
      if (!lined(end, piece[0])) ring.push(corner(ring[ring.length - 2] ?? end, end, piece[0]));
      ring.push(...piece);
      continue;
    }
    return close <= MAX_GAP && ring.length >= 3 ? ring : null;
  }
}

/**
 * Where the wall ending at `end` (coming from `prev`) meets the next one starting at `next`: the
 * last wall keeps its direction (horizontal → same y, vertical → same x) up to the next wall's line.
 */
function corner(prev: Pt, end: Pt, next: Pt): Pt {
  const horizontal = Math.abs(end.x - prev.x) >= Math.abs(end.y - prev.y);
  return horizontal ? { x: next.x, y: end.y } : { x: end.x, y: next.y };
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * The shipping docks' floor (2026-11-17, plant request): the trucks' bay sits outside the walls'
 * ring (the forklifts reach it through an opening), but it is floor too. Box around the trucks,
 * stretched to the walls right next to it (no wall is added). Null when the plan has no trucks.
 */
export function dockFloor(trucks: Box[], walls: Pt[][], reach = 120): Box | null {
  if (!trucks.length) return null;
  const b = {
    x0: Math.min(...trucks.map((t) => t.x0)),
    y0: Math.min(...trucks.map((t) => t.y0)),
    x1: Math.max(...trucks.map((t) => t.x1)),
    y1: Math.max(...trucks.map((t) => t.y1)),
  };
  const segs = walls.flatMap((w) => w.slice(1).map((q, i) => [w[i], q] as const));
  const overlapsY = (a: Pt, c: Pt) => Math.min(a.y, c.y) < b.y1 && Math.max(a.y, c.y) > b.y0;
  const overlapsX = (a: Pt, c: Pt) => Math.min(a.x, c.x) < b.x1 && Math.max(a.x, c.x) > b.x0;
  // nearest wall line on each side within reach: left (vertical), above / below (horizontal)
  const leftWalls = segs.filter(
    ([a, c]) => a.x === c.x && a.x <= b.x0 && b.x0 - a.x <= reach && overlapsY(a, c),
  );
  const left = leftWalls.map(([a]) => a.x);
  // where that left wall ends at the top: walls drawn by hand meet a few px off, and the gap
  // would show as a sliver of outside floor
  const leftTop = leftWalls.map(([a, c]) => Math.min(a.y, c.y));
  const above = segs
    .filter(([a, c]) => a.y === c.y && a.y <= b.y0 && b.y0 - a.y <= reach && overlapsX(a, c))
    .map(([a]) => a.y);
  const below = segs
    .filter(([a, c]) => a.y === c.y && a.y >= b.y1 && a.y - b.y1 <= reach && overlapsX(a, c))
    .map(([a]) => a.y);
  return {
    x0: left.length ? Math.max(...left) : b.x0,
    y0: above.length ? Math.min(Math.max(...above), ...leftTop) : b.y0,
    x1: b.x1,
    y1: below.length ? Math.min(...below) : b.y1,
  };
}

/** SVG path data of the outline. */
export const outlinePath = (ring: Pt[]) => `M${ring.map((p) => `${p.x} ${p.y}`).join("L")}Z`;
