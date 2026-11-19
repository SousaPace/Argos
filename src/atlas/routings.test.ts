import { describe, expect, it } from "vitest";
import type { PartRouteStep } from "./part-route";
import { routeWith, routingsFromRows, splitRoutings } from "./routings";

const header = ["Product", "Rtgcode", "Rtgseq", "Operation", "ManRate"];

describe("routingsFromRows", () => {
  it("keeps only parts with more than one routing, operations in Rtgseq order", () => {
    const parts = routingsFromRows([
      header,
      ["RB09908", "STANDARD", 325, "42RB115", 0],
      ["RB09908", "ALTERNATE", 75, "42CM000", 0],
      ["RB09908", "STANDARD", 75, "42CM000", 0],
      ["RB09908", "ALTERNATE", 325, "42RB116", 0],
      ["ONLY1", "STANDARD", 100, "42H0941", 0],
    ]);
    expect(Object.keys(parts)).toEqual(["RB09908"]);
    expect(parts.RB09908.STANDARD).toEqual([
      { seq: 75, operation: "42CM000" },
      { seq: 325, operation: "42RB115" },
    ]);
  });

  it("fails loudly when the export changes its columns", () => {
    expect(() => routingsFromRows([["Product", "Operation"]])).toThrow(/Rtgcode/);
  });
});

const atlas = (sequence: number, processCode: string, processName: string): PartRouteStep => ({
  sequence,
  processCode,
  processName,
  department: 100,
  requiresQualitySeal: false,
  stepClass: "OPERATIONAL",
});

describe("splitRoutings", () => {
  // RB09908 in Atlas: both routings merged, every step twice (2026-11-18)
  const merged = [
    atlas(1, "42CM000", "CENTRAL MELT"),
    atlas(2, "42CM000", "CENTRAL MELT"),
    atlas(3, "42RB115", "ROTOBLAST(WIRE MESH)"),
    atlas(4, "42RB116", "MABE WIRE MESH BELT SHOT BLAST"),
  ];
  const routings = splitRoutings(merged, {
    ALTERNATE: [
      { seq: 75, operation: "42CM000" },
      { seq: 325, operation: "42RB116" },
    ],
    STANDARD: [
      { seq: 75, operation: "42CM000" },
      { seq: 325, operation: "42RB115" },
    ],
  });

  it("STANDARD first, each routing numbered 1… with the Atlas names", () => {
    expect(routings.map((r) => r.code)).toEqual(["STANDARD", "ALTERNATE"]);
    expect(routings[0].steps.map((s) => [s.sequence, s.processCode, s.processName])).toEqual([
      [1, "42CM000", "CENTRAL MELT"],
      [2, "42RB115", "ROTOBLAST(WIRE MESH)"],
    ]);
    expect(routings[1].steps[1].processName).toBe("MABE WIRE MESH BELT SHOT BLAST");
  });

  it("routeWith shows the picked routing, STANDARD when none or unknown", () => {
    const route = { partNumber: "RB09908", description: null, version: 1, steps: merged, routings };
    expect(routeWith(route, "ALTERNATE").steps[1].processCode).toBe("42RB116");
    expect(routeWith(route, null).steps[1].processCode).toBe("42RB115");
    expect(routeWith(route, "PCASTRTG").steps).toHaveLength(2);
    const single = { ...route, routings: undefined };
    expect(routeWith(single, null).steps).toBe(merged);
  });
});
