import { AISLES, type Point } from "./layout";

type Segment = [Point, Point];

const key = (p: Point) => `${p.x},${p.y}`;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Closest point of a segment to p. */
function project(p: Point, [a, b]: Segment): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: Math.round(a.x + t * dx), y: Math.round(a.y + t * dy) };
}

/** Is q on segment s (within a pixel)? */
function onSegment(q: Point, s: Segment): boolean {
  return dist(q, project(q, s)) < 1;
}

/** Crossing point of two segments (aisles can be slanted: the render has perspective). */
function crossing([p, p2]: Segment, [q, q2]: Segment): Point | null {
  const r = { x: p2.x - p.x, y: p2.y - p.y };
  const s = { x: q2.x - q.x, y: q2.y - q.y };
  const den = r.x * s.y - r.y * s.x;
  if (den === 0) return null; // parallel
  const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / den;
  const u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: Math.round(p.x + t * r.x), y: Math.round(p.y + t * r.y) };
}

/** Nearest point on any aisle: where something standing at p enters the aisles. */
export function snapToAisle(p: Point, aisles: Segment[] = AISLES): Point {
  let best = aisles[0][0];
  for (const s of aisles) {
    const q = project(p, s);
    if (dist(p, q) < dist(p, best)) best = q;
  }
  return best;
}

/**
 * People prefer the green walkway (2026-11-11, the plant: "que vayan regularmente por el camino
 * verde"): any other lane costs this many times its length, so it is only used to reach what the
 * green walkway does not.
 */
export const OFF_PREFERRED_COST = 6;
/** They step off onto the nearest lane only when the green walkway is this much farther away. */
export const PREFERRED_SNAP_SLACK = 150;

/** Where p enters the lanes: on a preferred one unless it is much farther than the nearest lane. */
function entry(p: Point, aisles: Segment[], preferred?: Set<Segment>): Point {
  const any = snapToAisle(p, aisles);
  const mine = preferred && aisles.filter((s) => preferred.has(s));
  if (!mine?.length) return any;
  const green = snapToAisle(p, mine);
  return dist(p, green) <= dist(p, any) + PREFERRED_SNAP_SLACK ? green : any;
}

/**
 * Shortest path from `from` to `to` walking only along the aisles (Dijkstra over the aisle graph).
 * Returns the polyline including both ends. Pure geometry: no plant rules here.
 */
export function aislePath(
  from: Point,
  to: Point,
  aisles: Segment[] = AISLES,
  /** Segments of `aisles` walked by preference (see OFF_PREFERRED_COST); none = all equal. */
  preferred?: Set<Segment>,
): Point[] {
  const a = entry(from, aisles, preferred);
  const b = entry(to, aisles, preferred);

  // Every segment is split at its ends, its crossings with other aisles and the two entry points.
  const adj = new Map<string, { p: Point; edges: { to: string; w: number }[] }>();
  const node = (p: Point) => {
    const k = key(p);
    if (!adj.has(k)) adj.set(k, { p, edges: [] });
    return k;
  };
  for (const s of aisles) {
    const pts = [s[0], s[1], a, b].filter((q) => onSegment(q, s));
    for (const t of aisles) {
      const q = crossing(s, t);
      if (q) pts.push(q);
    }
    pts.sort((p, q) => dist(s[0], p) - dist(s[0], q));
    for (let i = 1; i < pts.length; i++) {
      const u = node(pts[i - 1]);
      const v = node(pts[i]);
      if (u === v) continue;
      const w =
        dist(pts[i - 1], pts[i]) * (preferred && !preferred.has(s) ? OFF_PREFERRED_COST : 1);
      adj.get(u)!.edges.push({ to: v, w });
      adj.get(v)!.edges.push({ to: u, w });
    }
  }

  const start = node(a);
  const goal = node(b);
  const best = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const open = new Set([start]);
  while (open.size) {
    let u = "";
    for (const k of open) if (!u || best.get(k)! < best.get(u)!) u = k;
    open.delete(u);
    if (u === goal) break;
    for (const e of adj.get(u)!.edges) {
      const d = best.get(u)! + e.w;
      if (d < (best.get(e.to) ?? Infinity)) {
        best.set(e.to, d);
        prev.set(e.to, u);
        open.add(e.to);
      }
    }
  }

  const walk: Point[] = [];
  if (best.has(goal)) {
    for (let k: string | undefined = goal; k; k = prev.get(k)) walk.unshift(adj.get(k)!.p);
  } else {
    walk.push(a, b); // disconnected aisles: straight line rather than nothing
  }
  return [from, ...walk, to];
}
