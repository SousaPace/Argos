"use client";

import { useEffect, useState } from "react";
import { aislePath, snapToAisle } from "@/plant-map/aisle-path";
import { MACHINES, type Point } from "@/plant-map/layout";

/**
 * DECORATION ONLY (mock): little forklifts driving along the aisles, picking up a box at one
 * machine and leaving it at another. They are random, not data from Atlas, and do nothing.
 */
const COUNT = 4;
const SPEED = 110; // image px per second
const PAUSE_MS = 1600; // loading / unloading
const BOX_TTL_MS = 9000; // how long a left box stays before fading out
const LANE = 12; // drive on the right of the aisle centerline

type Leg = { pts: Point[]; cum: number[]; len: number };
type Bot = {
  leg: Leg;
  start: number;
  pauseUntil: number;
  carrying: boolean;
  dest: Point; // machine the current leg goes to
  angle: number;
};
type Box = { id: number; x: number; y: number; until: number };

function makeLeg(pts: Point[]): Leg {
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, cum, len: cum[cum.length - 1] };
}

/** Position and heading at distance d along the leg. */
function along(leg: Leg, d: number, prevAngle: number): { p: Point; angle: number } {
  const { pts, cum } = leg;
  let i = 1;
  while (i < pts.length - 1 && cum[i] < d) i++;
  const a = pts[i - 1];
  const b = pts[i] ?? a;
  const seg = cum[i] - cum[i - 1];
  const t = seg > 0 ? Math.min(1, Math.max(0, (d - cum[i - 1]) / seg)) : 1;
  const angle = seg > 0 ? Math.atan2(b.y - a.y, b.x - a.x) : prevAngle;
  return { p: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angle };
}

const randomMachine = (not?: Point) => {
  let m;
  do m = MACHINES[Math.floor(Math.random() * MACHINES.length)];
  while (not && m.x === not.x && m.y === not.y);
  return m;
};

/** Aisle-only leg from a point on the aisles to the aisle spot in front of a machine. */
function legTo(from: Point, machine: Point): Leg {
  return makeLeg(aislePath(from, machine).slice(0, -1));
}

function lanePoint(p: Point, angle: number): Point {
  return { x: p.x - Math.sin(angle) * LANE, y: p.y + Math.cos(angle) * LANE };
}

type View = {
  bots: { x: number; y: number; deg: number; carrying: boolean }[];
  boxes: { id: number; x: number; y: number; opacity: number }[];
};

export function Forklifts() {
  // The simulation lives in the effect; render only draws the latest snapshot.
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const now = performance.now();
    const bots: Bot[] = Array.from({ length: COUNT }, (_, i) => {
      const at = snapToAisle(randomMachine());
      const dest = randomMachine();
      return {
        leg: legTo(at, dest),
        start: now + i * 700,
        pauseUntil: 0,
        carrying: i % 2 === 0,
        dest,
        angle: 0,
      };
    });
    let boxes: Box[] = [];
    let id = 0;
    let raf = 0;
    const tick = (t: number) => {
      for (const b of bots) {
        if (b.pauseUntil) {
          if (t < b.pauseUntil) continue;
          // Pause over: head to another machine from where it stands.
          b.pauseUntil = 0;
          const here = b.leg.pts[b.leg.pts.length - 1];
          b.dest = randomMachine(b.dest);
          b.leg = legTo(here, b.dest);
          b.start = t;
          continue;
        }
        const d = (Math.max(0, t - b.start) / 1000) * SPEED;
        if (d >= b.leg.len) {
          // Arrived in front of the machine: leave the box there, or pick one up.
          if (b.carrying) {
            const end = b.leg.pts[b.leg.pts.length - 1];
            boxes.push({
              id: ++id,
              x: end.x + (b.dest.x - end.x) * 0.45,
              y: end.y + (b.dest.y - end.y) * 0.45,
              until: t + BOX_TTL_MS,
            });
          }
          b.carrying = !b.carrying;
          b.pauseUntil = t + PAUSE_MS;
        }
      }
      boxes = boxes.filter((x) => x.until > t);
      setView({
        boxes: boxes.map((x) => ({ id: x.id, x: x.x, y: x.y, opacity: Math.min(1, (x.until - t) / 1500) })),
        bots: bots.map((b) => {
          const d = b.pauseUntil ? b.leg.len : (Math.max(0, t - b.start) / 1000) * SPEED;
          const { p, angle } = along(b.leg, d, b.angle);
          b.angle = angle;
          const q = lanePoint(p, angle);
          return { x: q.x, y: q.y, deg: (angle * 180) / Math.PI, carrying: b.carrying };
        }),
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!view) return null;
  return (
    <g pointerEvents="none" aria-hidden>
      {view.boxes.map((x) => (
        <g key={x.id} transform={`translate(${x.x} ${x.y})`} opacity={x.opacity}>
          <BoxShape />
        </g>
      ))}
      {view.bots.map((b, i) => (
        <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.deg}) scale(1.8)`}>
          <ForkliftShape carrying={b.carrying} />
        </g>
      ))}
    </g>
  );
}

/** Top view, facing +x (forks in front). */
function ForkliftShape({ carrying }: { carrying: boolean }) {
  return (
    <g>
      <ellipse cx={0} cy={2} rx={22} ry={13} fill="#000" opacity={0.3} />
      {[-11, 5].map((x) => (
        <g key={x}>
          <rect x={x} y={-12} width={7} height={3} rx={1} fill="#111" />
          <rect x={x} y={9} width={7} height={3} rx={1} fill="#111" />
        </g>
      ))}
      <rect x={-18} y={-9} width={5} height={18} rx={1.5} fill="#2b2b2b" />
      <rect x={-15} y={-10} width={24} height={20} rx={3} fill="#ff8a00" stroke="#111" strokeWidth={1.4} />
      <rect x={-10} y={-7} width={11} height={14} rx={2} fill="#1d1d1d" opacity={0.85} />
      <circle cx={-4} cy={0} r={3.6} fill="#2a78d6" stroke="#fff" strokeWidth={0.8} />
      <rect x={8} y={-9} width={3} height={18} fill="#555" />
      <rect x={11} y={-7} width={13} height={2.5} fill="#9aa4ae" />
      <rect x={11} y={4.5} width={13} height={2.5} fill="#9aa4ae" />
      {carrying && (
        <g transform="translate(18 0)">
          <BoxShape />
        </g>
      )}
    </g>
  );
}

function BoxShape() {
  return (
    <g>
      <rect x={-8} y={-8} width={16} height={16} rx={1.5} fill="#b07a3c" stroke="#5e3c17" strokeWidth={1.2} />
      <path d="M-8 0 H8 M0 -8 V8" stroke="#e0c48e" strokeWidth={1.4} />
    </g>
  );
}
