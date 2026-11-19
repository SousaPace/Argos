"use client";

import { useEffect, useState } from "react";
import type { Box } from "@/editor/render";
import { PersonShape } from "./simulation";

/**
 * DECORATION ONLY (mock), like the rest of the simulation. People pulling hand pallet jacks
 * (patines hidráulicos) along the strip in front of the finishing tables (2026-11-13, at the plant's
 * request): each one serves its own share of the tables — so they never cross — stopping at one,
 * picking up or leaving a box, then going to the next.
 */
const OPERATORS = 2;
const SPEED = 22; // plan px per second
const STOP_MS: [number, number] = [2500, 6000];
const LANE_OFFSET = 11; // lane centre above the tables' top edge

type Operator = {
  stops: number[]; // x of its tables
  at: number; // index of the table it is heading to / working at
  from: number;
  start: number;
  until: number; // end of the current move or stop
  moving: boolean;
  carrying: boolean;
  dir: 1 | -1;
};

const between = ([lo, hi]: [number, number]) => lo + Math.random() * (hi - lo);

export function PalletJacks({ tables }: { tables: Box[] }) {
  const [view, setView] = useState<
    { x: number; dir: 1 | -1; carrying: boolean; moving: boolean; step: number }[]
  >([]);
  const xs = tables.map((b) => (b.x0 + b.x1) / 2).sort((a, b) => a - b);
  const xsKey = xs.join(",");
  const y = Math.min(...tables.map((b) => b.y0)) - LANE_OFFSET;

  useEffect(() => {
    const centers = xsKey ? xsKey.split(",").map(Number) : [];
    const n = Math.min(OPERATORS, centers.length);
    if (!n) return;
    const now = performance.now();
    const ops: Operator[] = Array.from({ length: n }, (_, i) => {
      const stops = centers.slice(
        Math.floor((i * centers.length) / n),
        Math.floor(((i + 1) * centers.length) / n),
      );
      return {
        stops,
        at: 0,
        from: stops[0],
        start: now,
        until: now + i * 1500 + between(STOP_MS),
        moving: false,
        carrying: i % 2 === 0,
        dir: 1,
      };
    });
    let raf = 0;
    const tick = (t: number) => {
      for (const o of ops) {
        if (t < o.until) continue;
        if (o.moving) {
          // arrived: load or unload the box at this table
          o.moving = false;
          o.carrying = !o.carrying;
          o.from = o.stops[o.at];
          o.until = t + between(STOP_MS);
        } else if (o.stops.length > 1) {
          let next;
          do next = Math.floor(Math.random() * o.stops.length);
          while (next === o.at);
          o.from = o.stops[o.at];
          o.at = next;
          o.dir = o.stops[next] > o.from ? 1 : -1;
          o.moving = true;
          o.start = t;
          o.until = t + (Math.abs(o.stops[next] - o.from) / SPEED) * 1000;
        } else {
          o.until = t + between(STOP_MS);
          o.carrying = !o.carrying;
        }
      }
      setView(
        ops.map((o) => {
          const to = o.stops[o.at];
          const k = o.moving ? Math.min(1, (t - o.start) / Math.max(1, o.until - o.start)) : 1;
          return {
            x: o.from + (to - o.from) * k,
            dir: o.dir,
            carrying: o.carrying,
            moving: o.moving,
            step: o.moving ? Math.sin(t / 140) : 0,
          };
        }),
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [xsKey]);

  return (
    <g pointerEvents="none" aria-hidden>
      {view.map((o, i) => (
        <g key={i} transform={`translate(${o.x} ${y}) scale(${o.dir} 1)`}>
          <PalletJackShape carrying={o.carrying} walking={o.moving} step={o.step} />
        </g>
      ))}
    </g>
  );
}

/**
 * Top view of a worker pulling a hand pallet jack, heading +x: the worker in front, the handle,
 * the hydraulic unit, and the two forks trailing behind (a box on them when loaded).
 */
function PalletJackShape({
  carrying,
  walking,
  step,
}: {
  carrying: boolean;
  walking: boolean;
  step: number;
}) {
  return (
    <g>
      {/* forks */}
      <rect
        x={-30}
        y={-6}
        width={24}
        height={3.5}
        rx={1}
        fill="#9aa1a8"
        stroke="#222"
        strokeWidth={0.6}
      />
      <rect
        x={-30}
        y={2.5}
        width={24}
        height={3.5}
        rx={1}
        fill="#9aa1a8"
        stroke="#222"
        strokeWidth={0.6}
      />
      {carrying && (
        <rect
          x={-30}
          y={-8}
          width={22}
          height={16}
          rx={1.5}
          fill="#b07a3f"
          stroke="#4a2f12"
          strokeWidth={0.9}
        />
      )}
      {/* hydraulic unit + handle */}
      <rect
        x={-7}
        y={-6}
        width={6}
        height={12}
        rx={1.5}
        fill="#d62828"
        stroke="#222"
        strokeWidth={0.7}
      />
      <line x1={-1} y1={0} x2={6} y2={0} stroke="#222" strokeWidth={1.6} strokeLinecap="round" />
      <line x1={6} y1={-3} x2={6} y2={3} stroke="#222" strokeWidth={1.6} strokeLinecap="round" />
      {/* the worker, a bit smaller than the walking ones so the pair fits the strip */}
      <g transform="translate(11 0) scale(0.75)">
        <PersonShape walking={walking} step={step} vest="#ff8a00" helmet="#ffd400" />
      </g>
    </g>
  );
}
