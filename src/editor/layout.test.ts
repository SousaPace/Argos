import { describe, expect, it } from "vitest";
import {
  MAIN_LABEL,
  emptyLayout,
  getLabel,
  growLayout,
  itemLabels,
  patchLabel,
  type Item,
  type Layout,
} from "./layout";

describe("growLayout", () => {
  const base: Layout = {
    ...emptyLayout(),
    width: 1000,
    height: 800,
    items: [
      {
        id: "a",
        piece: "p",
        x: 10,
        y: 20,
        w: 100,
        h: 90,
        rot: 0,
        label: "DCM 1",
      },
    ],
    paths: [
      {
        id: "w",
        kind: "walk",
        points: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
        ],
      },
    ],
  };

  it("adds floor on the left and top by shifting everything right/down", () => {
    const l = growLayout(base, { left: 200, top: 100 });
    expect([l.width, l.height]).toEqual([1200, 900]);
    expect(l.items[0]).toMatchObject({ x: 210, y: 120, w: 100, h: 90 });
    expect(l.paths[0].points).toEqual([
      { x: 200, y: 100 },
      { x: 250, y: 100 },
    ]);
  });

  it("ignores zero and negative amounts", () => {
    expect(growLayout(base, { left: 0 })).toBe(base);
    expect(growLayout(base, { left: -50, top: -50 })).toBe(base);
  });
});

describe("labels", () => {
  const item: Item = {
    id: "a",
    piece: "p",
    x: 0,
    y: 0,
    w: 100,
    h: 90,
    rot: 0,
    label: "DCM 1",
    extraLabels: [
      { id: "e1", text: "Línea 2", style: { color: "#ff0000" } },
      { id: "e2", text: "" },
    ],
  };

  it("lists the main label first and skips empty ones", () => {
    expect(itemLabels(item).map((l) => [l.key, l.text])).toEqual([
      [MAIN_LABEL, "DCM 1"],
      ["e1", "Línea 2"],
    ]);
    expect(getLabel(item, "e1")?.style).toMatchObject({ color: "#ff0000", size: 13 });
  });

  it("patches one label without touching the others", () => {
    const moved = patchLabel(item, "e1", { style: { dx: 5 } });
    expect(moved.extraLabels?.[0].style).toEqual({ color: "#ff0000", dx: 5 });
    expect(moved.labelStyle).toBeUndefined();
    const main = patchLabel(item, MAIN_LABEL, { text: "DCM 2", style: { bg: null } });
    expect([main.label, main.labelStyle]).toEqual(["DCM 2", { bg: null }]);
    expect(patchLabel(moved, "e1", { style: null }).extraLabels?.[0].style).toBeUndefined();
  });
});
