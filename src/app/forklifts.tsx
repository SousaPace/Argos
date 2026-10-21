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
          // Aisles are one forklift wide on the render: drive on the centerline.
          return { x: p.x, y: p.y, deg: (angle * 180) / Math.PI, carrying: b.carrying };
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
        <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.deg})`}>
          <ForkliftShape carrying={b.carrying} />
        </g>
      ))}
    </g>
  );
}

/** Sprites (top view). The forklift faces +x, forks in front, like the routing angles. */
const FORKLIFT = { src: "/plant/forklift.webp", w: 54, h: 24 }; // aisle-wide (~24 px on the render)
const CRATE = { src: "/plant/crate.webp", w: 21, h: 17 };

function ForkliftShape({ carrying }: { carrying: boolean }) {
  // Vehicle centered on the path; the forks take the front ~25% of the sprite.
  const left = -FORKLIFT.w * 0.45;
  return (
    <g>
      <image href={FORKLIFT.src} x={left} y={-FORKLIFT.h / 2} width={FORKLIFT.w} height={FORKLIFT.h} />
      {carrying && (
        <g transform={`translate(${left + FORKLIFT.w * 0.86} 0)`}>
          <BoxShape />
        </g>
      )}
    </g>
  );
}

function BoxShape() {
  return <image href={CRATE.src} x={-CRATE.w / 2} y={-CRATE.h / 2} width={CRATE.w} height={CRATE.h} />;
}
