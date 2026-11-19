"use client";

import { useEffect, useRef, useState } from "react";
import { aislePath, snapToAisle } from "@/plant-map/aisle-path";
import { RENDER_GEOMETRY, type SimGeometry } from "@/plant-map/geometry";
import type { Point } from "@/plant-map/layout";
import type { Spot, ZoneKind } from "@/plant-map/walkways";

/**
 * DECORATION ONLY (mock). Forklifts run trips (aluminum from fusion → a few machines → storage)
 * over random machines, people walk and work, and the quarantine / storage crate counts move with
 * them. Nothing here comes from or goes to Atlas. The screen labels it simulated.
 *
 * Click a forklift or a person to drive it with W A S D (or the arrows): forklifts stay on the
 * aisles, people walk anywhere on the floor. Esc or clicking it again hands it back to its route.
 */
const FORKLIFTS = 5; // matches the mock fleet size shown in the panel
const PEOPLE = 10;
const FORKLIFT_SPEED = 110; // image px per second
const PERSON_SPEED = 32;
const HANDLING_MS = 1600; // loading / unloading at a stop
const PROCESS_MS = 3500; // a crate stays at a machine this long before the next pickup
const ZONE_MAX = 24;
const SHIP_EVERY_MS = 20_000; // storage slowly empties so its count stays bounded
const DRIVE_SPEED = { forklift: FORKLIFT_SPEED, person: PERSON_SPEED * 2 }; // when driven by hand
// Collisions (2026-11-13, plant request): forklifts drive on their lane's centre (lanes are one
// forklift wide and often run along the green walkway, which is for people only) and stop while a
// forklift or a person is right ahead. Two meeting head-on keep going and each moves over to its
// right just while they cross — the whole way on the side that has no green walkway.
const PASS_GAP = 28; // forklift sprite is 24 wide: centres this far apart clear each other
const LOOK_AHEAD = { forklift: 70, person: 55 }; // how far ahead it watches
const LANE_CLEAR = { forklift: 24, person: 20 }; // half-width of what counts as "in its lane"
const GIVE_UP_MS = 8000; // a jam between forklifts that lasts longer than this lets it go on
const STOP_QUEUE = 60; // waits this far from a stop another forklift is working at
const PERSON_LOOK_AHEAD = 40; // people stop for a forklift this close in front of them
const PERSON_GIVE_UP_MS = 6000;

/** Which agent is being driven by hand. */
type Selection = { kind: "forklift" | "person"; i: number };

/** Key → screen direction (y grows downwards). */
const DRIVE_KEYS: Record<string, Point> = {
  w: { x: 0, y: -1 },
  arrowup: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  arrowdown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  arrowleft: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  arrowright: { x: 1, y: 0 },
};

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
  pos: Point; // last drawn position
  manual: Point | null; // set while driven by hand
  dist: number; // driven along the current leg
  centre: Point; // position on the lane (pos = centre + off)
  off: Point; // current sideways shift (eased): 0 unless pulled aside
  blockedSince: number; // 0 = not waiting for anything
  passWith: number | null; // crossing this forklift, met head-on
  passShift: number; // how far it moves over to its right while crossing
  waitingFor: number[]; // people it is stopped for
};

const FORKLIFT_COLORS = ["#ffd166", "#5ec8ff", "#ff8ad8", "#9dff7a", "#ffa94d"];

/** A trip: aluminum from fusion, 2-4 different machines, then a storage zone. */
function randomTrip(g: SimGeometry): JobStop[] {
  const machines = [...g.machines]
    .sort(() => Math.random() - 0.5)
    .slice(0, 2 + Math.floor(Math.random() * 3));
  const zone = pick(g.zones.flatMap((z, i) => (z.kind === "STORAGE" ? [i] : [])));
  return [
    { at: g.fusionDock, kind: "FUSION" },
    ...machines.map((m): JobStop => ({ at: m, kind: "MACHINE" })),
    { at: g.zones[zone], kind: "STORAGE", zone },
  ];
}

/** Aisle-only leg from a point on the aisles to the aisle spot in front of the destination. */
const forkliftLeg = (g: SimGeometry, from: Point, to: Point) =>
  makeLeg(aislePath(from, to, g.aisles).slice(0, -1));

/**
 * Which forklifts must wait this frame: something is right ahead in their lane (from last frame's
 * positions). Two meeting head-on do not wait: they cross, each moved over (see PASS_GAP). Two
 * waiting for each other otherwise (a crossing) would wait forever: the one listed first goes. A
 * forklift jam that lasts over GIVE_UP_MS is let go; people always stop it.
 */
function blockedForklifts(
  forklifts: Forklift[],
  people: Person[],
  t: number,
  g: SimGeometry,
): boolean[] {
  const moving = forklifts.map(
    (f) => !f.manual && !f.busyUntil && t >= f.start && f.dist < f.leg.len,
  );
  const relative = (f: Forklift, q: Point) => {
    const hx = Math.cos(f.angle);
    const hy = Math.sin(f.angle);
    const rx = q.x - f.pos.x;
    const ry = q.y - f.pos.y;
    return { ahead: rx * hx + ry * hy, side: -rx * hy + ry * hx };
  };
  const inLane = (f: Forklift, q: Point, kind: "forklift" | "person") => {
    const { ahead, side } = relative(f, q);
    return ahead > 0 && ahead < LOOK_AHEAD[kind] && Math.abs(side) < LANE_CLEAR[kind];
  };
  // crossings already under way end once the other one is behind or gone
  for (const f of forklifts) {
    if (f.passWith === null) continue;
    const { ahead } = relative(f, forklifts[f.passWith].pos);
    const d = Math.hypot(
      forklifts[f.passWith].pos.x - f.pos.x,
      forklifts[f.passWith].pos.y - f.pos.y,
    );
    if (ahead < -LANE_CLEAR.forklift || d > LOOK_AHEAD.forklift * 1.5) f.passWith = null;
  }
  const ahead = forklifts.map((f, i) =>
    moving[i]
      ? forklifts.flatMap((o, j) => (j !== i && inLane(f, o.pos, "forklift") ? [j] : []))
      : [],
  );
  const headOn = (i: number, j: number) =>
    moving[i] &&
    moving[j] &&
    ahead[i].includes(j) &&
    ahead[j].includes(i) &&
    Math.cos(forklifts[i].angle - forklifts[j].angle) < -0.5;
  forklifts.forEach((f, i) => {
    for (const j of ahead[i]) {
      if (j < i || !headOn(i, j) || f.passWith === j) continue;
      const o = forklifts[j];
      const fFree = rightIsClear(g, f);
      const oFree = rightIsClear(g, o);
      const share = fFree === oFree ? 0.5 : fFree ? 1 : 0;
      f.passWith = j;
      o.passWith = i;
      f.passShift = PASS_GAP * share;
      o.passShift = PASS_GAP * (1 - share);
    }
  });
  return forklifts.map((f, i) => {
    f.waitingFor = [];
    if (!moving[i]) return false;
    const jammed = f.blockedSince > 0 && t - f.blockedSince > GIVE_UP_MS;
    // its stop is taken by one working there: wait short of it (two trips to the same machine)
    const end = f.leg.pts[f.leg.pts.length - 1];
    const stopTaken =
      f.leg.len - f.dist < STOP_QUEUE &&
      forklifts.some(
        (o, j) => j !== i && !moving[j] && Math.hypot(o.pos.x - end.x, o.pos.y - end.y) < 30,
      );
    f.waitingFor = people.flatMap((p, k) => (inLane(f, p.manual ?? p.pos, "person") ? [k] : []));
    const byPerson = f.waitingFor.length > 0;
    const byForklift =
      !jammed &&
      ahead[i].some((j) => !(j === f.passWith && moving[j]) && !(ahead[j].includes(i) && i < j));
    const waiting = byPerson || byForklift || stopTaken;
    f.blockedSince = waiting ? f.blockedSince || t : 0;
    return waiting;
  });
}

/**
 * Which walking people stop this frame: a forklift right in front of them — unless that forklift
 * is itself stopped for them (both would wait forever). After PERSON_GIVE_UP_MS they go on.
 */
function blockedPeople(people: Person[], forklifts: Forklift[], t: number): boolean[] {
  return people.map((p, k) => {
    const walking = !p.manual && !p.idleUntil && t >= p.start && p.dist < p.leg.len;
    const hx = Math.cos(p.angle);
    const hy = Math.sin(p.angle);
    const waiting =
      walking &&
      !(p.waitingSince && t - p.waitingSince > PERSON_GIVE_UP_MS) &&
      forklifts.some((f) => {
        if (f.waitingFor.includes(k)) return false;
        const rx = f.pos.x - p.pos.x;
        const ry = f.pos.y - p.pos.y;
        const ahead = rx * hx + ry * hy;
        return ahead > 0 && ahead < PERSON_LOOK_AHEAD && Math.abs(-rx * hy + ry * hx) < 26;
      });
    p.waitingSince = waiting ? p.waitingSince || t : 0;
    return waiting;
  });
}

/** Whether moving PASS_GAP to its right keeps the forklift off the green walkway. */
function rightIsClear(g: SimGeometry, f: Forklift): boolean {
  const q = {
    x: f.centre.x - Math.sin(f.angle) * PASS_GAP,
    y: f.centre.y + Math.cos(f.angle) * PASS_GAP,
  };
  for (const [a, b] of g.greenWalkways) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = dx || dy ? ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy) : 0;
    const u = Math.min(1, Math.max(0, k));
    // walkway 24 wide + forklift 24 wide: closer than 24 means they overlap
    if (Math.hypot(q.x - (a.x + dx * u), q.y - (a.y + dy * u)) < 24) return false;
  }
  return true;
}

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
  pos: Point;
  manual: Point | null;
  dist: number; // walked along the current leg
  waitingSince: number; // 0 = not stopped for a forklift
};

const VESTS = ["#ff8a00", "#ffd166", "#2a78d6", "#1baf7a", "#e5484d"];
const HELMETS = ["#ffd400", "#ffffff", "#ffd400", "#2a78d6"];

/**
 * People keep to the green walkway (other lanes only where it does not reach), then step off it to
 * the machine / office they go to.
 */
const personLeg = (g: SimGeometry, from: Point, to: Spot) =>
  makeLeg(aislePath(from, to, g.walkways, g.greenWalkways));

// ───────────── component ─────────────

type View = {
  forklifts: {
    x: number;
    y: number;
    deg: number;
    carrying: boolean;
    color: string;
    path: Point[]; // rest of the current leg, drawn faintly
    selected: boolean;
  }[];
  people: {
    x: number;
    y: number;
    deg: number;
    walking: boolean;
    step: number;
    vest: string;
    helmet: string;
    selected: boolean;
  }[];
  crates: { id: number; x: number; y: number; opacity: number }[];
  zones: number[];
};

export function Simulation({
  geometry: g = RENDER_GEOMETRY,
  hintAt,
  showRoutes = false,
}: {
  geometry?: SimGeometry;
  /** Draw each forklift's route ahead as a dotted line. */
  showRoutes?: boolean;
  /** Top center of the visible map, where the driving hint goes. */
  hintAt?: Point;
}) {
  // The simulation lives in the effect; render only draws the latest snapshot.
  const [view, setView] = useState<View | null>(null);
  // Hand driving: the selection and the held keys live in refs so the animation loop reads them.
  const [selected, setSelected] = useState<Selection | null>(null);
  const selectedRef = useRef<Selection | null>(null);
  const held = useRef(new Set<string>());
  const select = (next: Selection | null) => {
    selectedRef.current = next;
    held.current.clear();
    setSelected(next);
  };
  const toggle = (kind: Selection["kind"], i: number) =>
    select(selected?.kind === kind && selected.i === i ? null : { kind, i });

  useEffect(() => {
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && e.target.closest("input, textarea, select") !== null;
    const down = (e: KeyboardEvent) => {
      if (!selectedRef.current || typing(e)) return;
      const k = e.key.toLowerCase();
      if (k === "escape") return select(null);
      if (k in DRIVE_KEYS) {
        held.current.add(k);
        e.preventDefault(); // arrows would scroll
      }
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.key.toLowerCase());
    const clear = () => held.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const now = performance.now();
    const zones = g.zones.map(() => 3 + Math.floor(Math.random() * 8));

    const forklifts: Forklift[] = Array.from({ length: FORKLIFTS }, (_, i) => {
      const stops = randomTrip(g);
      return {
        stops,
        stop: 0,
        leg: forkliftLeg(g, snapToAisle(pick(g.machines), g.aisles), stops[0].at),
        start: now + i * 1500,
        busyUntil: 0,
        waitingProcess: false,
        carrying: false,
        angle: 0,
        color: FORKLIFT_COLORS[i % FORKLIFT_COLORS.length],
        pos: { x: 0, y: 0 },
        manual: null,
        dist: 0,
        centre: { x: 0, y: 0 },
        off: { x: 0, y: 0 },
        blockedSince: 0,
        passWith: null,
        passShift: 0,
        waitingFor: [],
      };
    });

    const people: Person[] = Array.from({ length: PEOPLE }, (_, i) => {
      const spot = pick(g.spots);
      return {
        leg: personLeg(g, pick(g.spots), spot),
        start: now + i * 400,
        idleUntil: 0,
        dist: 0,
        waitingSince: 0,
        spot,
        angle: 0,
        vest: VESTS[i % VESTS.length],
        helmet: HELMETS[i % HELMETS.length],
        pos: { x: 0, y: 0 },
        manual: null,
      };
    });

    // Crates left at machines while "in process", keyed by forklift (one per forklift at most).
    const parked = new Map<number, { id: number; at: Point }>();
    let fading: { id: number; at: Point; until: number }[] = [];
    let crateId = 0;
    let nextShip = now + SHIP_EVERY_MS;
    let raf = 0;
    let last = now;

    /** Held keys → unit direction (diagonals normalized), or null when no key is held. */
    const heldDirection = (): Point | null => {
      let x = 0;
      let y = 0;
      for (const k of held.current) {
        x += DRIVE_KEYS[k].x;
        y += DRIVE_KEYS[k].y;
      }
      const len = Math.hypot(x, y);
      return len ? { x: x / len, y: y / len } : null;
    };

    const headTo = (f: Forklift, t: number) => {
      const here = f.leg.pts[f.leg.pts.length - 1];
      f.leg = forkliftLeg(g, here, f.stops[f.stop].at);
      f.start = t;
      f.dist = 0;
    };

    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000); // clamp: a background tab must not teleport
      last = t;
      const sel = selectedRef.current;
      const dir = heldDirection();

      // Take over / hand back. Handing back resumes the route from where it was left.
      forklifts.forEach((f, i) => {
        const mine = sel?.kind === "forklift" && sel.i === i;
        if (mine && !f.manual) f.manual = snapToAisle(f.pos, g.aisles);
        if (!mine && f.manual) {
          f.leg = forkliftLeg(g, f.manual, f.stops[f.stop].at);
          f.start = t;
          f.dist = 0;
          f.busyUntil = 0;
          if (f.waitingProcess) {
            f.waitingProcess = false;
            parked.delete(i);
            f.carrying = true;
          }
          f.manual = null;
        }
        if (f.manual && dir) {
          // Move, then snap back onto the aisles: it slides along them and turns at crossings.
          const next = snapToAisle(
            {
              x: f.manual.x + dir.x * DRIVE_SPEED.forklift * dt,
              y: f.manual.y + dir.y * DRIVE_SPEED.forklift * dt,
            },
            g.aisles,
          );
          if (next.x !== f.manual.x || next.y !== f.manual.y)
            f.angle = Math.atan2(next.y - f.manual.y, next.x - f.manual.x);
          f.manual = next;
        }
      });
      people.forEach((p, i) => {
        const mine = sel?.kind === "person" && sel.i === i;
        if (mine && !p.manual) p.manual = { ...p.pos };
        if (!mine && p.manual) {
          p.leg = personLeg(g, p.manual, p.spot);
          p.start = t;
          p.dist = 0;
          p.idleUntil = 0;
          p.manual = null;
        }
        if (p.manual && dir) {
          p.manual = {
            x: Math.min(g.width, Math.max(0, p.manual.x + dir.x * DRIVE_SPEED.person * dt)),
            y: Math.min(g.height, Math.max(0, p.manual.y + dir.y * DRIVE_SPEED.person * dt)),
          };
          p.angle = Math.atan2(dir.y, dir.x);
        }
      });

      const blocked = blockedForklifts(forklifts, people, t, g);
      const peopleBlocked = blockedPeople(people, forklifts, t);
      forklifts.forEach((f, i) => {
        if (f.manual) return;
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
            f.stops = randomTrip(g);
            f.stop = 0;
          } else {
            f.stop++;
          }
          headTo(f, t);
          return;
        }
        if (t < f.start) return;
        if (f.dist < f.leg.len) {
          if (!blocked[i]) f.dist = Math.min(f.leg.len, f.dist + FORKLIFT_SPEED * dt);
          if (f.dist < f.leg.len) return;
        }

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
        const storage = g.zones.flatMap((z, i) =>
          z.kind === "STORAGE" && zones[i] > 0 ? [i] : [],
        );
        if (storage.length) zones[pick(storage)]--;
      }

      for (const [pi, p] of people.entries()) {
        if (p.manual) continue;
        if (p.idleUntil) {
          if (t < p.idleUntil) continue;
          p.idleUntil = 0;
          let next;
          do next = pick(g.spots);
          while (next === p.spot);
          p.leg = personLeg(g, p.spot, next);
          p.dist = 0;
          p.spot = next;
          p.start = t;
          continue;
        }
        if (t < p.start) continue;
        if (!peopleBlocked[pi]) p.dist = Math.min(p.leg.len, p.dist + PERSON_SPEED * dt);
        if (p.dist >= p.leg.len) p.idleUntil = t + between(p.spot.dwell) * 1000;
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
        forklifts: forklifts.map((f, i) => {
          const selected = sel?.kind === "forklift" && sel.i === i;
          if (f.manual) {
            f.pos = f.manual;
            f.centre = f.manual;
            return {
              x: f.manual.x,
              y: f.manual.y,
              deg: (f.angle * 180) / Math.PI,
              carrying: f.carrying,
              color: f.color,
              path: [],
              selected,
            };
          }
          const driving = !f.busyUntil;
          const d = driving ? f.dist : f.leg.len;
          const { p: centre, angle } = along(f.leg, d, f.angle);
          f.angle = angle;
          f.centre = centre;
          // eased: moving over and back onto the lane are seen, not jumped
          const aside = f.passWith === null ? 0 : f.passShift;
          const k = Math.min(1, dt * 10);
          f.off = {
            x: f.off.x + (-Math.sin(angle) * aside - f.off.x) * k,
            y: f.off.y + (Math.cos(angle) * aside - f.off.y) * k,
          };
          const p = { x: centre.x + f.off.x, y: centre.y + f.off.y };
          f.pos = p;
          const rest = driving ? [p, ...f.leg.pts.filter((_, k) => f.leg.cum[k] > d)] : [];
          // Aisles are one forklift wide on the render: drive on the centerline.
          return {
            x: p.x,
            y: p.y,
            deg: (angle * 180) / Math.PI,
            carrying: f.carrying,
            color: f.color,
            path: rest,
            selected,
          };
        }),
        people: people.map((h, i) => {
          const selected = sel?.kind === "person" && sel.i === i;
          if (h.manual) {
            return {
              x: h.manual.x,
              y: h.manual.y,
              deg: (h.angle * 180) / Math.PI,
              walking: dir !== null,
              step: dir ? Math.sin(t / 110) : 0,
              vest: h.vest,
              helmet: h.helmet,
              selected,
            };
          }
          const walking = !h.idleUntil && t >= h.start && !h.waitingSince;
          const d = h.idleUntil ? h.leg.len : h.dist;
          const { p, angle } = along(h.leg, d, h.angle);
          h.angle = angle;
          h.pos = p;
          return {
            x: p.x,
            y: p.y,
            deg: (angle * 180) / Math.PI,
            walking,
            step: walking ? Math.sin(t / 140) : 0,
            vest: h.vest,
            helmet: h.helmet,
            selected,
          };
        }),
        zones: [...zones],
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [g]);

  if (!view) return null;
  return (
    <g pointerEvents="none" aria-hidden>
      {/* each forklift's route ahead (dotted line): hidden since 2026-11-04, at the plant's request */}
      {showRoutes &&
        view.forklifts.map((f, i) =>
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
        <g key={i} transform={`translate(${p.x} ${p.y})`}>
          {p.selected && <DriveRing r={20} />}
          <g transform={`rotate(${p.deg})`}>
            <PersonShape walking={p.walking} step={p.step} vest={p.vest} helmet={p.helmet} />
          </g>
          <HitTarget r={16} label="persona" onClick={() => toggle("person", i)} />
        </g>
      ))}
      {view.forklifts.map((f, i) => (
        <g key={i} transform={`translate(${f.x} ${f.y})`}>
          {f.selected && <DriveRing r={34} />}
          <g transform={`rotate(${f.deg})`}>
            <ForkliftShape carrying={f.carrying} />
          </g>
          <HitTarget r={26} label="montacargas" onClick={() => toggle("forklift", i)} />
        </g>
      ))}
      {selected && <DriveHint kind={selected.kind} at={hintAt ?? { x: g.width / 2, y: 8 }} />}
      {g.zones.map((z, i) => (
        <ZoneCount key={z.id} x={z.x} y={z.y} kind={z.kind} count={view.zones[i]} />
      ))}
    </g>
  );
}

/** Invisible click area, bigger than the sprite (they are small and moving). */
function HitTarget({ r, label, onClick }: { r: number; label: string; onClick: () => void }) {
  return (
    <circle
      r={r}
      fill="transparent"
      pointerEvents="all"
      className="cursor-pointer"
      onClick={onClick}
    >
      <title>{`Clic para manejar este ${label} con W A S D`}</title>
    </circle>
  );
}

/** Pulsing ring on the agent being driven. */
function DriveRing({ r }: { r: number }) {
  return (
    <g>
      <circle r={r} fill="none" stroke="#0f1419" strokeWidth={6} />
      <circle r={r} fill="none" stroke="#ffffff" strokeWidth={3} />
      <circle r={r} fill="none" stroke="#ffffff" strokeWidth={2}>
        <animate
          attributeName="r"
          values={`${r};${r + 14};${r}`}
          dur="1.2s"
          repeatCount="indefinite"
        />
        <animate
          attributeName="stroke-opacity"
          values="0.9;0;0.9"
          dur="1.2s"
          repeatCount="indefinite"
        />
      </circle>
    </g>
  );
}

/** How to drive / let go, top center of the map. */
function DriveHint({ kind, at }: { kind: Selection["kind"]; at: Point }) {
  const text = `Manejando ${kind === "forklift" ? "montacargas" : "persona"}: W A S D o flechas · Esc o clic para soltar`;
  const w = text.length * 7.6 + 24;
  return (
    <g transform={`translate(${at.x - w / 2} ${at.y})`}>
      <rect width={w} height={30} rx={6} fill="#0f1419" opacity={0.9} />
      <text x={w / 2} y={20} textAnchor="middle" fontSize={14} fontWeight={800} fill="#ffffff">
        {text}
      </text>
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
export function PersonShape({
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
