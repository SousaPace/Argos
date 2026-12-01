"use client";

import type { PartRoute } from "@/atlas/part-route";
import type { Box } from "@/editor/render";
import { aislePath, snapToAisle } from "@/plant-map/aisle-path";
import type { Segment } from "@/plant-map/geometry";
import type { Point } from "@/plant-map/layout";
import { stepPlace } from "@/plant-map/route-places";
import { BRAND } from "@/ui/tokens";

/**
 * Color of a part's route on the map and of the route panel's "on the map" tags. Cyan on purpose:
 * it must not read as any machine state (blue OK, yellow Process…) nor as the Argos selection blue.
 * Map artwork, not a theme color (candidate for src/ui/tokens.ts as MAP.route).
 */
export const ROUTE = "#22d3ee";

/** A stop of the route on the map: one or more consecutive steps at the same place. */
export type RouteStop = { at: Point; steps: number[]; label: string };

const center = (b: Box): Point => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });

/** The boxes of the plan a route can stop at besides the labeled places. */
export type RouteAreas = {
  /** The machine the part is running on now: casting and trim. */
  castOn: Box;
  finishing: Box | null;
  /** The warehouse racks block (where SHIP arrives). */
  warehouse: Box | null;
  /** The trucks at the dock (outside services). */
  truck: Box | null;
  /** Inspección recibo (the inspection right after an outside service). */
  receiving: Box | null;
};

/**
 * The route's steps that have a place on the plan, in route order. Casting and trim go on the
 * machine the part is running on now; steps without a place yet are left out of the drawing (the
 * route panel lists them as pending).
 */
export function routeStops(
  route: PartRoute,
  places: Map<string, Box>,
  areas: RouteAreas,
): RouteStop[] {
  const labels = new Set(places.keys());
  const stops: RouteStop[] = [];
  route.steps.forEach((s, i) => {
    const p = stepPlace(s, labels, route.steps[i - 1] ?? null);
    const box =
      p.kind === "cast" || p.kind === "trim"
        ? areas.castOn
        : p.kind === "finishing"
          ? areas.finishing
          : p.kind === "warehouse"
            ? areas.warehouse
            : p.kind === "outside"
              ? areas.truck
              : p.kind === "receiving"
                ? areas.receiving
                : p.kind === "place"
                  ? places.get(p.key)
                  : null;
    if (!box) return;
    const at = center(box);
    const last = stops.at(-1);
    if (last && last.at.x === at.x && last.at.y === at.y) last.steps.push(s.sequence);
    else stops.push({ at, steps: [s.sequence], label: p.label });
  });
  return stops;
}

/**
 * The path a part follows (2026-11-17, plant request): from each stop to the next along the
 * forklift lanes, with the step numbers on each stop. Drawn over the machines, under the drawer.
 */
export function RouteOverlay({ stops, aisles }: { stops: RouteStop[]; aisles: Segment[] }) {
  if (stops.length === 0) return null;
  const legs = stops.slice(1).map((s, i) => {
    const a = stops[i].at;
    const b = s.at;
    if (!aisles.length) return [a, b];
    return [a, ...aislePath(snapToAisle(a, aisles), snapToAisle(b, aisles), aisles), b];
  });
  const line = (pts: Point[]) => pts.map((q) => `${q.x},${q.y}`).join(" ");
  return (
    <g pointerEvents="none" aria-label="Ruta de la pieza">
      {legs.map((pts, i) => (
        <g key={i}>
          <polyline
            points={line(pts)}
            fill="none"
            stroke={BRAND.dark}
            strokeWidth={14}
            strokeLinejoin="round"
          />
          <polyline
            points={line(pts)}
            fill="none"
            stroke={ROUTE}
            strokeWidth={7}
            strokeLinejoin="round"
            strokeDasharray="18 10"
          />
        </g>
      ))}
      {stops.map((s, i) => {
        const text = s.steps.join("·");
        const w = Math.max(34, 14 + text.length * 13);
        return (
          <g key={i} transform={`translate(${s.at.x} ${s.at.y})`}>
            <title>{`Pasos ${text}: ${s.label}`}</title>
            <rect
              x={-w / 2}
              y={-17}
              width={w}
              height={34}
              rx={17}
              fill={ROUTE}
              stroke={BRAND.dark}
              strokeWidth={3}
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={20}
              fontWeight={800}
              fill={BRAND.dark}
            >
              {text}
            </text>
          </g>
        );
      })}
    </g>
  );
}
