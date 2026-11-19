import { describe, expect, it } from "vitest";
import { collectionGaps, machineTimeline, type StateRow } from "./timeline";

const T0 = Date.parse("2026-10-27T12:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const row = (from: number, to: number, over: Partial<StateRow> = {}): StateRow => ({
  since: at(from),
  until: at(to),
  status: 1,
  mode: 2,
  dieId: "D1",
  part: "A",
  partName: "Part A",
  ...over,
});
const H = 60 * 60_000;

describe("machineTimeline", () => {
  it("joins rows across the one-minute sampling gap", () => {
    const t = machineTimeline([row(0, 9), row(10, 20, { status: 2 })], T0, T0 + H);
    expect(t.segments.map((s) => [s.from - T0, s.to - T0])).toEqual([
      [0, 10 * 60_000],
      [10 * 60_000, 20 * 60_000],
    ]);
  });

  it("leaves a collection outage as no data", () => {
    const t = machineTimeline([row(0, 10), row(30, 60)], T0, T0 + H);
    expect(t.byStatus.get(null)).toBe(20 * 60_000);
    expect(t.byStatus.get(1)).toBe(40 * 60_000);
  });

  it("clips to the window", () => {
    const t = machineTimeline([row(-30, 30)], T0, T0 + H);
    expect(t.segments[0].from).toBe(T0);
  });

  it("records a part change with the Die setup time around it", () => {
    const t = machineTimeline(
      [
        row(0, 10),
        row(11, 20, { status: 6 }),
        row(21, 30, { status: 6, part: "B", dieId: "D2" }),
        row(31, 60, { part: "B", dieId: "D2" }),
      ],
      T0,
      T0 + H,
    );
    expect(t.changes).toHaveLength(1);
    expect(t.changes[0]).toMatchObject({ fromPart: "A", toPart: "B", fromDie: "D1", toDie: "D2" });
    expect(t.changes[0].setupMs).toBe(20 * 60_000);
    expect(t.runs.map((r) => r.part)).toEqual(["A", "B"]);
  });

  it("does not count a sample without part (offline) as a change", () => {
    const t = machineTimeline(
      [row(0, 10), row(11, 20, { status: 0, part: "NA", dieId: null }), row(21, 30)],
      T0,
      T0 + H,
    );
    expect(t.changes).toEqual([]);
    expect(t.runs).toHaveLength(1);
  });

  it("marks a change found after a collection outage as happening during it", () => {
    const t = machineTimeline([row(0, 10), row(40, 60, { part: "B" })], T0, T0 + H);
    expect(t.changes[0]).toMatchObject({ at: T0 + 40 * 60_000, gapSince: T0 + 10 * 60_000 });
  });

  it("an offline stretch with data (no part) is not an outage", () => {
    const t = machineTimeline(
      [row(0, 10), row(11, 30, { status: 0, part: null }), row(31, 60, { part: "B" })],
      T0,
      T0 + H,
    );
    expect(t.changes[0]).toMatchObject({ at: T0 + 31 * 60_000, gapSince: null });
  });

  it("gives a change between continuous samples its exact time", () => {
    const t = machineTimeline([row(0, 10), row(11, 60, { part: "B" })], T0, T0 + H);
    expect(t.changes[0].gapSince).toBeNull();
  });
});

describe("collectionGaps", () => {
  it("returns only the time no machine has data", () => {
    const a = machineTimeline([row(0, 20), row(50, 60)], T0, T0 + H);
    const b = machineTimeline([row(0, 10), row(55, 60)], T0, T0 + H);
    expect(collectionGaps([a, b], T0, T0 + H, 10 * 60_000)).toEqual([
      { from: T0 + 20 * 60_000, to: T0 + 50 * 60_000 },
    ]);
  });

  it("ignores gaps shorter than the minimum", () => {
    const a = machineTimeline([row(0, 20), row(25, 60)], T0, T0 + H);
    expect(collectionGaps([a], T0, T0 + H, 10 * 60_000)).toEqual([]);
  });
});
