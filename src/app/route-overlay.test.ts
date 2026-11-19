import { describe, expect, it } from "vitest";
import type { PartRouteStep } from "@/atlas/part-route";
import type { Box } from "@/editor/render";
import { routeStops } from "./route-overlay";

const box = (x: number, y: number): Box => ({ x0: x, y0: y, x1: x + 10, y1: y + 10 });
const step = (sequence: number, processCode: string, processName: string | null = null) =>
  ({
    sequence,
    processCode,
    processName,
    department: null,
    requiresQualitySeal: false,
    stepClass: "OPERATIONAL",
  }) satisfies PartRouteStep;
const route = (steps: PartRouteStep[]) => ({
  partNumber: "P1",
  description: null,
  version: 1,
  steps,
});
const areas = {
  castOn: box(0, 0),
  finishing: box(100, 0),
  warehouse: box(200, 0),
  truck: box(300, 0),
  receiving: box(400, 0),
};

describe("routeStops", () => {
  it("cast and trim are one stop on the machine running the part", () => {
    const stops = routeStops(route([step(10, "42H0611"), step(20, "42TR000")]), new Map(), areas);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toMatchObject({ at: { x: 5, y: 5 }, steps: [10, 20] });
  });

  it("outside service → truck; the inspection after it → Inspección recibo (2026-11-18)", () => {
    const stops = routeStops(
      route([
        step(10, "42H0611"),
        step(20, "42IN000", "INSPECT"),
        step(30, "42OS003", "OS PAINT"),
        step(40, "42IN000", "INSPECT"),
        step(50, "42SH000"),
      ]),
      new Map(),
      areas,
    );
    // step 20 (an inspection not after an outside service) stays pending: not drawn
    expect(stops.map((s) => [s.at.x, s.steps])).toEqual([
      [5, [10]],
      [305, [30]],
      [405, [40]],
      [205, [50]],
    ]);
  });
});
