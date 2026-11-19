import { describe, expect, it } from "vitest";
import { NO_FILTER, filterBoxes, paginate } from "./filter";
import type { WarehouseBox } from "./racks";

const box = (id: number, patch: Partial<WarehouseBox> = {}): WarehouseBox => ({
  id,
  kind: "FG",
  partNumber: "C188092970000",
  wipStepCode: null,
  wipStepSeq: null,
  rack: "A/B",
  side: "A",
  position: 1,
  pieces: 24,
  addedOn: "2026-11-06",
  shopOrder: "4241234/1",
  shopOrderDate: "2026-11-01",
  ...patch,
});

const boxes = [
  box(1),
  box(2, { kind: "WIP", wipStepCode: "42CN150", side: "B" }),
  box(3, { rack: "C/D", side: "C", partNumber: null }),
  box(4, { kind: "WIP", rack: "C/D", side: "D" }),
];
const ids = (f: Partial<typeof NO_FILTER>) =>
  filterBoxes(boxes, { ...NO_FILTER, ...f }).map((b) => b.id);

describe("filterBoxes", () => {
  it("keeps everything with no filter", () => expect(ids({})).toEqual([1, 2, 3, 4]));
  it("filters by kind", () => expect(ids({ kind: "WIP" })).toEqual([2, 4]));
  it("filters by rack and side", () => {
    expect(ids({ rack: "C/D" })).toEqual([3, 4]);
    expect(ids({ side: "B" })).toEqual([2]);
  });
  it("filters by complete / incomplete data", () => {
    // 3 has no part number, 4 is WIP without a step
    expect(ids({ data: "incomplete" })).toEqual([3, 4]);
    expect(ids({ data: "complete" })).toEqual([1, 2]);
  });
  it("combines filters with the text search", () =>
    expect(ids({ kind: "FG", text: " c/d " })).toEqual([3]));
});

describe("paginate", () => {
  const rows = Array.from({ length: 65 }, (_, i) => i + 1);
  it("cuts pages of 30", () => {
    expect(paginate(rows, 1)).toMatchObject({
      page: 1,
      pages: 3,
      from: 1,
      to: 30,
    });
    expect(paginate(rows, 3)).toMatchObject({
      rows: [61, 62, 63, 64, 65],
      from: 61,
      to: 65,
    });
  });
  it("clamps a page that no longer exists", () => {
    expect(paginate(rows, 9).page).toBe(3);
    expect(paginate(rows, 0).page).toBe(1);
  });
  it("has one empty page when there are no rows", () =>
    expect(paginate([], 1)).toMatchObject({
      rows: [],
      page: 1,
      pages: 1,
      from: 0,
      to: 0,
    }));
});
