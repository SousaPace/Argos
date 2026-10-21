"use client";

import { useEffect, useState } from "react";
import { aislePath, snapToAisle } from "@/plant-map/aisle-path";
import { AISLES, MACHINES, type Point } from "@/plant-map/layout";
import { SPOTS, WALKWAYS, ZONES, type Spot, type ZoneKind } from "@/plant-map/walkways";

/**
 * DECORATION ONLY (mock): forklifts moving crates, people walking and working, and the crate
 * counts of quarantine / storage those forklifts produce. All random: nothing here comes from
 * Atlas and nothing does anything. The screen labels it as simulated.
 */
const FORKLIFTS = 5; // matches the mock fleet size shown in the panel
const PEOPLE = 10;
const FORKLIFT_SPEED = 110; // image px per second
const PERSON_SPEED = 32;
const PAUSE_MS = 1600; // loading / unloading
const BOX_TTL_MS = 9000; // a crate left at a machine fades out after this
const ZONE_TRIP = 0.35; // share of forklift trips that go to quarantine / storage
const ZONE_MAX = 24;

type Leg = { pts: Point[]; cum: number[]; len: number };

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

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const between = ([lo, hi]: [number, number]) => lo + Math.random() * (hi - lo);

// ───────────── forklifts ─────────────

type Dest = { at: Point; zone: number | null }; // zone = index in ZONES
type Forklift = {
  leg: Leg;
  start: number;
  pauseUntil: number;
  carrying: boolean;
  dest: Dest;
  angle: number;
};

function nextDest(prev?: Dest): Dest {
  if (Math.random() < ZONE_TRIP) {
    const zone = Math.floor(Math.random() * ZONES.length);
    if (prev?.zone !== zone) return { at: ZONES[zone], zone };
  }
  let m;
  do m = pick(MACHINES);
  while (prev && prev.zone === null && m.x === prev.at.x && m.y === prev.at.y);
  return { at: m, zone: null };
}

/** Aisle-only leg from a point on the aisles to the aisle spot in front of the destination. */
const forkliftLeg = (from: Point, to: Point) => makeLeg(aislePath(from, to, AISLES).slice(0, -1));

// ───────────── people ─────────────

type Person = {
  leg: Leg;
  start: number;
  idleUntil: number;
  spot: Spot;
  angle: number;
  vest: string;
  helmet: string;
};

const VESTS = ["#ff8a00", "#ffd166", "#2a78d6", "#1baf7a", "#e5484d"];
const HELMETS = ["#ffd400", "#ffffff", "#ffd400", "#2a78d6"];

/** People walk the aisles and the walkways between machines, then step into the spot. */
const personLeg = (from: Point, to: Spot) => makeLeg(aislePath(from, to, WALKWAYS));

// ───────────── component ─────────────

type View = {
  forklifts: { x: number; y: number; deg: number; carrying: boolean }[];
  people: {
    x: number;
    y: number;
    deg: number;
    walking: boolean;
    step: number;
    vest: string;
    helmet: string;
  }[];
  boxes: { id: number; x: number; y: number; opacity: number }[];
  zones: number[];
};

export function Simulation() {
  // The simulation lives in the effect; render only draws the latest snapshot.
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const now = performance.now();
    const zones = ZONES.map(() => 3 + Math.floor(Math.random() * 8));
    const forklifts: Forklift[] = Array.from({ length: FORKLIFTS }, (_, i) => {
      const dest = nextDest();
      return {
        leg: forkliftLeg(snapToAisle(pick(MACHINES), AISLES), dest.at),
        start: now + i * 700,
        pauseUntil: 0,
        carrying: i % 2 === 0,
        dest,
        angle: 0,
      };
    });
    const people: Person[] = Array.from({ length: PEOPLE }, (_, i) => {
      const spot = pick(SPOTS);
      return {
        leg: personLeg(pick(SPOTS), spot),
        start: now + i * 400,
        idleUntil: 0,
        spot,
        angle: 0,
        vest: VESTS[i % VESTS.length],
        helmet: HELMETS[i % HELMETS.length],
      };
    });
    let boxes: { id: number; x: number; y: number; until: number }[] = [];
    let id = 0;
    let raf = 0;

    const tick = (t: number) => {
      for (const f of forklifts) {
        if (f.pauseUntil) {
          if (t < f.pauseUntil) continue;
          f.pauseUntil = 0;
          const here = f.leg.pts[f.leg.pts.length - 1];
          f.dest = nextDest(f.dest);
          f.leg = forkliftLeg(here, f.dest.at);
          f.start = t;
          continue;
        }
        if (((t - f.start) / 1000) * FORKLIFT_SPEED < f.leg.len) continue;
        // Arrived: drop or pick up a crate.
        const z = f.dest.zone;
        if (z !== null) {
          if (f.carrying && zones[z] < ZONE_MAX) {
            zones[z]++;
            f.carrying = false;
          } else if (!f.carrying && zones[z] > 0) {
            zones[z]--;
            f.carrying = true;
          }
        } else if (f.carrying) {
          const end = f.leg.pts[f.leg.pts.length - 1];
          boxes.push({
            id: ++id,
            x: end.x + (f.dest.at.x - end.x) * 0.45,
            y: end.y + (f.dest.at.y - end.y) * 0.45,
            until: t + BOX_TTL_MS,
          });
          f.carrying = false;
        } else {
          f.carrying = true;
        }
        f.pauseUntil = t + PAUSE_MS;
      }

      for (const p of people) {
        if (p.idleUntil) {
          if (t < p.idleUntil) continue;
          p.idleUntil = 0;
          let next;
          do next = pick(SPOTS);
          while (next === p.spot);
          p.leg = personLeg(p.spot, next);
          p.spot = next;
          p.start = t;
          continue;
        }
        if (((t - p.start) / 1000) * PERSON_SPEED >= p.leg.len)
          p.idleUntil = t + between(p.spot.dwell) * 1000;
      }

      boxes = boxes.filter((b) => b.until > t);
      setView({
        boxes: boxes.map((b) => ({
          id: b.id,
          x: b.x,
          y: b.y,
          opacity: Math.min(1, (b.until - t) / 1500),
        })),
        forklifts: forklifts.map((f) => {
          const d = f.pauseUntil ? f.leg.len : (Math.max(0, t - f.start) / 1000) * FORKLIFT_SPEED;
          const { p, angle } = along(f.leg, d, f.angle);
          f.angle = angle;
          // Aisles are one forklift wide on the render: drive on the centerline.
          return { x: p.x, y: p.y, deg: (angle * 180) / Math.PI, carrying: f.carrying };
        }),
        people: people.map((h) => {
          const walking = !h.idleUntil && t >= h.start;
          const d = h.idleUntil ? h.leg.len : (Math.max(0, t - h.start) / 1000) * PERSON_SPEED;
          const { p, angle } = along(h.leg, d, h.angle);
          h.angle = angle;
          return {
            x: p.x,
            y: p.y,
            deg: (angle * 180) / Math.PI,
            walking,
            step: walking ? Math.sin(t / 140) : 0,
            vest: h.vest,
            helmet: h.helmet,
          };
        }),
        zones: [...zones],
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!view) return null;
  return (
    <g pointerEvents="none" aria-hidden>
      {view.boxes.map((b) => (
        <g key={b.id} transform={`translate(${b.x} ${b.y})`} opacity={b.opacity}>
          <Crate />
        </g>
      ))}
      {view.people.map((p, i) => (
        <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.deg})`}>
          <PersonShape walking={p.walking} step={p.step} vest={p.vest} helmet={p.helmet} />
        </g>
      ))}
      {view.forklifts.map((f, i) => (
        <g key={i} transform={`translate(${f.x} ${f.y}) rotate(${f.deg})`}>
          <ForkliftShape carrying={f.carrying} />
        </g>
      ))}
      {ZONES.map((z, i) => (
        <ZoneCount key={z.id} x={z.x} y={z.y} kind={z.kind} count={view.zones[i]} />
      ))}
    </g>
  );
}

/** Sprites (top view). The forklift faces +x, forks in front, like the routing angles. */
const FORKLIFT = { src: "/plant/forklift.webp", w: 54, h: 24 }; // aisle-wide (~24 px on the render)
const CRATE = { src: "/plant/crate.webp", size: 18 };

function ForkliftShape({ carrying }: { carrying: boolean }) {
  // Vehicle centered on the path; the forks take the front ~25% of the sprite.
  const left = -FORKLIFT.w * 0.45;
  return (
    <g>
      <image
        href={FORKLIFT.src}
        x={left}
        y={-FORKLIFT.h / 2}
        width={FORKLIFT.w}
        height={FORKLIFT.h}
      />
      {carrying && (
        <g transform={`translate(${left + FORKLIFT.w * 0.86} 0)`}>
          <Crate />
        </g>
      )}
    </g>
  );
}

function Crate({ size = CRATE.size }: { size?: number }) {
  return <image href={CRATE.src} x={-size / 2} y={-size / 2} width={size} height={size} />;
}

/** Top view of a worker facing +x: hard hat, shoulders in a hi-vis vest, feet when walking. */
function PersonShape({
  walking,
  step,
  vest,
  helmet,
}: {
  walking: boolean;
  step: number;
  vest: string;
  helmet: string;
}) {
  // Drawn at 1.6× so a person reads at map scale (~16 px shoulders vs ~24 px aisle).
  return (
    <g transform="scale(1.6)">
      <ellipse cx={1} cy={1.5} rx={6} ry={8} fill="#000" opacity={0.3} />
      {walking && (
        <>
          <ellipse cx={step * 4} cy={-3} rx={2.6} ry={1.6} fill="#222" />
          <ellipse cx={-step * 4} cy={3} rx={2.6} ry={1.6} fill="#222" />
        </>
      )}
      <ellipse cx={0} cy={0} rx={4} ry={7.5} fill={vest} stroke="#111" strokeWidth={0.9} />
      <circle cx={0.5} cy={0} r={3.8} fill={helmet} stroke="#111" strokeWidth={0.9} />
    </g>
  );
}

const ZONE_LABEL: Record<ZoneKind, string> = { QUARANTINE: "Cuarentena", STORAGE: "Almacén" };

function ZoneCount({ x, y, kind, count }: Point & { kind: ZoneKind; count: number }) {
  const w = 128;
  return (
    <g transform={`translate(${x - w / 2} ${y - 46})`}>
      <rect
        width={w}
        height={40}
        rx={6}
        fill="#ffffffee"
        stroke={kind === "QUARANTINE" ? "#b3121b" : "#144f9e"}
        strokeWidth={3}
      />
      <g transform="translate(20 20)">
        <Crate size={24} />
      </g>
      <text x={38} y={17} fontSize={13} fontWeight={800} fill="#0f1419">
        {ZONE_LABEL[kind]}
      </text>
      <text x={38} y={33} fontSize={13} fill="#0f1419">
        <tspan fontWeight={900}>{count}</tspan> cajas · sim.
      </text>
    </g>
  );
}
