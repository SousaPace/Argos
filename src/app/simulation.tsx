"use client";

import { useEffect, useState } from "react";
import { aislePath, snapToAisle } from "@/plant-map/aisle-path";
import { AISLES, MACHINES, type Point } from "@/plant-map/layout";
import { FUSION_DOCK, SPOTS, WALKWAYS, ZONES, type Spot, type ZoneKind } from "@/plant-map/walkways";

/**
 * DECORATION ONLY (mock). Forklifts run trips (aluminum from fusion → a few machines → storage)
 * over random machines, people walk and work, and the quarantine / storage crate counts move with
 * them. Nothing here comes from or goes to Atlas. The screen labels it simulated.
 */
const FORKLIFTS = 5; // matches the mock fleet size shown in the panel
const PEOPLE = 10;
const FORKLIFT_SPEED = 110; // image px per second
const PERSON_SPEED = 32;
const HANDLING_MS = 1600; // loading / unloading at a stop
const PROCESS_MS = 3500; // a crate stays at a machine this long before the next pickup
const ZONE_MAX = 24;
const SHIP_EVERY_MS = 20_000; // storage slowly empties so its count stays bounded

/** One stop of a trip, placed on the map. */
type JobStop = { at: Point; kind: "FUSION" | "MACHINE" | "STORAGE"; zone?: number };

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

type Forklift = {
  stops: JobStop[]; // current trip
  stop: number; // index of the stop it is heading to / working at
  leg: Leg;
  start: number;
  busyUntil: number; // handling or waiting at a stop
  waitingProcess: boolean; // crate left at a machine, waiting to pick it up again
  carrying: boolean;
  angle: number;
  color: string;
};

const FORKLIFT_COLORS = ["#ffd166", "#5ec8ff", "#ff8ad8", "#9dff7a", "#ffa94d"];

const STORAGE = ZONES.flatMap((z, i) => (z.kind === "STORAGE" ? [i] : []));

/** A trip: aluminum from fusion, 2-4 different machines, then a storage zone. */
function randomTrip(): JobStop[] {
  const machines = [...MACHINES].sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 3));
  const zone = pick(STORAGE);
  return [
    { at: FUSION_DOCK, kind: "FUSION" },
    ...machines.map((m): JobStop => ({ at: m, kind: "MACHINE" })),
    { at: ZONES[zone], kind: "STORAGE", zone },
  ];
}

/** Aisle-only leg from a point on the aisles to the aisle spot in front of the destination. */
const forkliftLeg = (from: Point, to: Point) => makeLeg(aislePath(from, to, AISLES).slice(0, -1));

/** Where a crate sits when left at a stop: between the aisle and the machine / zone. */
function dropPoint(leg: Leg, to: Point): Point {
  const end = leg.pts[leg.pts.length - 1];
  return { x: end.x + (to.x - end.x) * 0.45, y: end.y + (to.y - end.y) * 0.45 };
}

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
  forklifts: {
    x: number;
    y: number;
    deg: number;
    carrying: boolean;
    color: string;
    path: Point[]; // rest of the current leg, drawn faintly
  }[];
  people: {
    x: number;
    y: number;
    deg: number;
    walking: boolean;
    step: number;
    vest: string;
    helmet: string;
  }[];
  crates: { id: number; x: number; y: number; opacity: number }[];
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
      const stops = randomTrip();
      return {
        stops,
        stop: 0,
        leg: forkliftLeg(snapToAisle(pick(MACHINES), AISLES), stops[0].at),
        start: now + i * 1500,
        busyUntil: 0,
        waitingProcess: false,
        carrying: false,
        angle: 0,
        color: FORKLIFT_COLORS[i % FORKLIFT_COLORS.length],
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

    // Crates left at machines while "in process", keyed by forklift (one per forklift at most).
    const parked = new Map<number, { id: number; at: Point }>();
    let fading: { id: number; at: Point; until: number }[] = [];
    let crateId = 0;
    let nextShip = now + SHIP_EVERY_MS;
    let raf = 0;

    const headTo = (f: Forklift, t: number) => {
      const here = f.leg.pts[f.leg.pts.length - 1];
      f.leg = forkliftLeg(here, f.stops[f.stop].at);
      f.start = t;
    };

    const tick = (t: number) => {
      forklifts.forEach((f, i) => {
        const stop = f.stops[f.stop];
        if (f.busyUntil) {
          if (t < f.busyUntil) return;
          f.busyUntil = 0;
          if (f.waitingProcess) {
            // Process "done": pick the crate up again and take it to the next stop.
            f.waitingProcess = false;
            parked.delete(i);
            f.carrying = true;
            f.busyUntil = t + HANDLING_MS;
            return;
          }
          if (f.stop === f.stops.length - 1) {
            // Delivered to storage: start a new trip.
            f.stops = randomTrip();
            f.stop = 0;
          } else {
            f.stop++;
          }
          headTo(f, t);
          return;
        }
        if (((t - f.start) / 1000) * FORKLIFT_SPEED < f.leg.len) return;

        // Arrived at the stop.
        if (stop.kind === "FUSION") {
          f.carrying = true; // aluminum loaded
          f.busyUntil = t + HANDLING_MS;
        } else if (stop.kind === "MACHINE") {
          parked.set(i, { id: ++crateId, at: dropPoint(f.leg, stop.at) });
          f.carrying = false;
          f.waitingProcess = true;
          f.busyUntil = t + HANDLING_MS + PROCESS_MS;
        } else {
          if (stop.zone !== undefined && zones[stop.zone] < ZONE_MAX) zones[stop.zone]++;
          fading.push({ id: ++crateId, at: dropPoint(f.leg, stop.at), until: t + 2500 });
          f.carrying = false;
          f.busyUntil = t + HANDLING_MS;
        }
      });

      if (t >= nextShip) {
        nextShip = t + SHIP_EVERY_MS;
        const storage = ZONES.flatMap((z, i) => (z.kind === "STORAGE" && zones[i] > 0 ? [i] : []));
        if (storage.length) zones[pick(storage)]--;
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

      fading = fading.filter((c) => c.until > t);
      setView({
        crates: [
          ...[...parked.values()].map((c) => ({ id: c.id, x: c.at.x, y: c.at.y, opacity: 1 })),
          ...fading.map((c) => ({
            id: c.id,
            x: c.at.x,
            y: c.at.y,
            opacity: Math.min(1, (c.until - t) / 1200),
          })),
        ],
        forklifts: forklifts.map((f) => {
          const driving = !f.busyUntil;
          const d = driving ? (Math.max(0, t - f.start) / 1000) * FORKLIFT_SPEED : f.leg.len;
          const { p, angle } = along(f.leg, d, f.angle);
          f.angle = angle;
          const rest = driving ? [p, ...f.leg.pts.filter((_, k) => f.leg.cum[k] > d)] : [];
          // Aisles are one forklift wide on the render: drive on the centerline.
          return {
            x: p.x,
            y: p.y,
            deg: (angle * 180) / Math.PI,
            carrying: f.carrying,
            color: f.color,
            path: rest,
          };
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
      {view.forklifts.map((f, i) =>
        f.path.length > 1 ? (
          <polyline
            key={`path-${i}`}
            points={f.path.map((q) => `${q.x},${q.y}`).join(" ")}
            fill="none"
            stroke={f.color}
            strokeWidth={3}
            strokeDasharray="2 7"
            strokeLinecap="round"
            opacity={0.85}
          />
        ) : null,
      )}
      {view.crates.map((c) => (
        <g key={c.id} transform={`translate(${c.x} ${c.y})`} opacity={c.opacity}>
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
const FORKLIFT = { src: "/plant/forklift.webp", w: 54, h: 24 }; // aisle-wide on the render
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
