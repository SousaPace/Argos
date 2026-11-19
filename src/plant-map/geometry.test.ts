import { describe, expect, it } from "vitest";
import { emptyLayout, type Item, type Layout } from "@/editor/layout";
import {
  contentBounds,
  geometryFromLayout,
  largestNetwork,
  layoutMachines,
  weld,
  type Segment,
} from "./geometry";

const item = (id: string, piece: string, x: number, y: number, label = ""): Item => ({
  id,
  piece,
  x,
  y,
  w: 100,
  h: 80,
  rot: 0,
  label,
});

describe("lanes drawn by hand", () => {
  // a T junction drawn 20 px short, plus a lane far away
  const segs: Segment[] = [
    [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    [
      { x: 100, y: 20 },
      { x: 100, y: 200 },
    ],
    [
      { x: 900, y: 900 },
      { x: 1000, y: 900 },
    ],
  ];

  it("weld moves an end that stops short onto the lane it meets", () => {
    expect(weld(segs, 40)[1][0]).toEqual({ x: 100, y: 0 });
    expect(weld(segs, 10)[1][0]).toEqual({ x: 100, y: 20 }); // farther than the tolerance
  });

  it("keeps only the biggest connected network", () => {
    expect(largestNetwork(weld(segs, 40))).toHaveLength(2);
    expect(largestNetwork(segs)).toHaveLength(1);
  });
});

describe("machines on the layout", () => {
  const layout: Layout = {
    ...emptyLayout(),
    items: [
      item("a", "maquina", 0, 0, "DCM 3"),
      item("b", "maquina", 200, 0, "dcm32"),
      item("c", "maquina", 400, 0, "DCM 47\nlínea 2"),
      item("d", "toolroom", 600, 0, "TOOL ROOM"),
    ],
  };

  it("finds the DCM pieces and the serial the plant gave for each name", () => {
    const m = layoutMachines(layout);
    expect(m.map((x) => [x.id, x.name, x.ser])).toEqual([
      ["a", "DCM 3", "DA6009"], // serial differs from the name
      ["b", "DCM 32", null], // the DCM screen does not report it
      ["c", "DCM 47", undefined], // not in the plant's list: matched by name
    ]);
    expect(m[0]).toMatchObject({ x: 50, y: 40 });
  });
});

describe("simulation geometry from the layout", () => {
  const layout: Layout = {
    ...emptyLayout(),
    items: [
      item("m", "maquina", 0, 100, "DCM 8"),
      item("q", "almacen-cuarentena", 300, 100),
      item("f", "fusion-central", 600, 100, "FUSION"),
    ],
    paths: [
      {
        id: "p",
        kind: "forklift",
        points: [
          { x: 0, y: 50 },
          { x: 800, y: 50 },
        ],
      },
    ],
  };

  it("takes storage and quarantine from the pieces, fusion as the pickup", () => {
    const g = geometryFromLayout(layout)!;
    expect(g.zones.map((z) => z.kind)).toEqual(["STORAGE", "QUARANTINE"]);
    expect(g.fusionDock).toEqual({ x: 650, y: 140 });
    expect(g.machines).toHaveLength(1);
    expect(g.spots.map((s) => s.label)).toEqual(["fusion", "DCM 8"]);
  });

  it("has no geometry without lanes", () => {
    expect(geometryFromLayout({ ...layout, paths: [] })).toBeNull();
  });

  it("frames what is drawn, not the whole floor", () => {
    expect(contentBounds(layout, 10)).toEqual({ x0: -10, y0: 40, x1: 810, y1: 190 });
  });
});
