import { describe, expect, it } from "vitest";
import { emptyLayout, type Item, type Layout } from "@/editor/layout";
import { racksFromLayout, summarize, type WarehouseBox } from "./racks";

const rack = (id: string, x: number, y: number, label: string): Item => ({
  id,
  piece: "m-rack-malla",
  x,
  y,
  w: 220,
  h: 55,
  rot: 0,
  label,
});

const layout: Layout = {
  ...emptyLayout(),
  items: [
    rack("1", 700, 100, "A\nB"),
    rack("2", 920, 100, "A\nB"),
    rack("3", 700, 300, "M"),
    rack("4", 0, 0, ""), // no label: not a warehouse rack
    { ...rack("5", 0, 500, "A\nB"), piece: "maquina" }, // not a rack piece
  ],
};

describe("warehouse racks", () => {
  it("a row of rack pieces with the same letters is one rack, each letter a side", () => {
    expect(racksFromLayout(layout)).toEqual([
      { name: "A/B", sides: ["A", "B"], box: { x0: 700, y0: 100, x1: 1140, y1: 155 } },
      { name: "M", sides: ["M"], box: { x0: 700, y0: 300, x1: 920, y1: 355 } },
    ]);
  });

  it("counts boxes per side and per part number", () => {
    const box = (id: number, side: string, partNumber: string, kind: "FG" | "WIP") =>
      ({ id, kind, partNumber, side, rack: "A/B" }) as WarehouseBox;
    const s = summarize(racksFromLayout(layout)[0], [
      box(1, "A", "P1", "FG"),
      box(2, "A", "P1", "WIP"),
      box(3, "A", "P2", "FG"),
      box(4, "B", "P1", "FG"),
      { ...box(5, "A", "P9", "FG"), rack: "M" },
    ]);
    expect([s.total, s.fg, s.wip, s.capacity]).toEqual([4, 3, 1, 360]);
    expect(s.bySide[0]).toEqual({
      side: "A",
      total: 3,
      capacity: 180,
      fullPositions: [],
      parts: [
        { partNumber: "P1", fg: 1, wip: 1 },
        { partNumber: "P2", fg: 1, wip: 0 },
      ],
    });
    expect(s.bySide[1].total).toBe(1);
  });

  it("a position is full with 6 boxes", () => {
    const boxes = Array.from(
      { length: 7 },
      (_, i) =>
        ({
          id: i,
          kind: "FG",
          partNumber: "P",
          rack: "A/B",
          side: "A",
          position: i < 6 ? 3 : 4,
        }) as WarehouseBox,
    );
    expect(summarize(racksFromLayout(layout)[0], boxes).bySide[0].fullPositions).toEqual([3]);
  });
});
