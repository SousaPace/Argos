import { describe, expect, it } from "vitest";
import { emptyLayout, type Item, type Layout, type Path } from "@/editor/layout";
import {
  areaName,
  areasFromLayout,
  missingFields,
  misplaced,
  racksFromLayout,
  zoneOf,
  type WarehouseBox,
} from "./racks";
import { suggestPlaces } from "./suggest";
import { validateBox, type BoxInput } from "./validate";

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
const building = (id: string, x0: number, y0: number, x1: number, y1: number, name: string) =>
  ({
    id,
    kind: "building",
    name,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  }) as Path;

const layout: Layout = {
  ...emptyLayout(),
  items: [rack("1", 0, 0, "E\nF"), rack("2", 0, 100, "G\nH"), rack("3", 500, 0, "AD20")],
  paths: [
    building("a", 300, 0, 400, 40, "AD 22\nRECIBO"),
    building("b", 300, 50, 400, 80, "AD 22 FG"),
    building("c", 300, 90, 400, 120, "AD 22 FG"),
    building("d", 300, 200, 400, 400, "AD 24"),
  ],
};

const box = (over: Partial<WarehouseBox>): WarehouseBox => ({
  id: 1,
  kind: "FG",
  partNumber: "P1",
  wipStepCode: null,
  wipStepSeq: null,
  rack: "G/H",
  side: "G",
  position: 1,
  pieces: 10,
  addedOn: "2026-11-17",
  shopOrder: null,
  shopOrderDate: null,
  ...over,
});

describe("warehouse zones and areas", () => {
  it("reads AD names however they are written", () => {
    expect(areaName("AD 22\nRECIBO")).toBe("AD22 RECIBO");
    expect(areaName("ad20")).toBe("AD20");
    expect(areaName("A\nB")).toBeNull();
  });

  it("finds the AD areas (racks and buildings); same name = one area of several pieces", () => {
    const areas = areasFromLayout(layout);
    expect(areas.map((a) => a.name)).toEqual(["AD20", "AD22 FG", "AD22 RECIBO", "AD24"]);
    expect(areas.find((a) => a.name === "AD22 FG")?.parts).toHaveLength(2);
    // the lettered racks stay apart (their capacity math does not change)
    expect(racksFromLayout(layout).map((r) => r.name)).toEqual(["E/F", "G/H"]);
  });

  it("sides A–E are WIP, F–M FG; AD20 is Área 21 FG; AD 22 by its use", () => {
    expect(zoneOf("E/F", "E")?.id).toBe("RACK_WIP");
    expect(zoneOf("E/F", "F")?.id).toBe("RACK_FG");
    expect(zoneOf("AD20", "AD20")?.id).toBe("AREA21_FG");
    expect(zoneOf("AD22 RECIBO", "AD22 RECIBO")?.id).toBe("AREA22_RECIBO");
    expect(zoneOf("AD22", "AD22")).toBeNull(); // not told which of its uses
  });

  it("only warns about a box out of its zone", () => {
    expect(misplaced(box({ rack: "E/F", side: "E" }))).toBe("FG en zona Racks · WIP");
    expect(misplaced(box({ kind: "WIP", rack: "AD24", side: "AD24" }))).toBeNull();
    expect(misplaced(box({}))).toBeNull();
  });

  it("an area box needs no position to be complete", () => {
    expect(missingFields(box({ rack: "AD24", side: "AD24", position: null }))).toEqual([]);
    expect(missingFields(box({ position: null }))).toEqual(["posición"]);
  });

  it("validation takes an area and ignores a position typed for it", () => {
    const input: BoxInput = {
      kind: "FG",
      partNumber: "P1",
      wipStep: "",
      rack: "AD24",
      side: "AD24",
      position: "7",
      pieces: "",
      addedOn: "",
      shopOrder: "",
      shopOrderDate: "",
      copies: 1,
    };
    const places = [...racksFromLayout(layout), ...areasFromLayout(layout)];
    const r = validateBox(input, {
      racks: places,
      route: undefined,
      today: "2026-11-17",
      occupied: 0,
    });
    expect("value" in r && r.value).toMatchObject({ rack: "AD24", side: "AD24", position: null });
  });
});

describe("suggested places", () => {
  const racks = racksFromLayout(layout);
  it("same part first (fullest), then empty positions, only in the box's zone", () => {
    const boxes = [
      box({ id: 1, side: "G", position: 5 }),
      box({ id: 2, side: "H", position: 2 }),
      box({ id: 3, side: "H", position: 2 }),
      box({ id: 4, rack: "E/F", side: "F", position: 1, partNumber: "OTHER" }),
    ];
    expect(suggestPlaces("FG", "p1", racks, boxes).map((s) => `${s.side}${s.position}`)).toEqual([
      "H2",
      "G5",
      "F2",
    ]);
    // WIP only goes to A–E
    expect(suggestPlaces("WIP", null, racks, []).every((s) => s.side === "E")).toBe(true);
  });

  it("a full position is not suggested", () => {
    const full = Array.from({ length: 6 }, (_, i) =>
      box({ id: i, rack: "E/F", side: "F", position: 1 }),
    );
    expect(suggestPlaces("FG", "P1", racks, full)[0]).toMatchObject({ side: "F", position: 2 });
  });
});
