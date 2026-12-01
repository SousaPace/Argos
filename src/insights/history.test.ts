import { describe, expect, it } from "vitest";
import {
  COMPARABLE_MIN_SHARE,
  FAULT,
  TOP_N,
  coverageInsight,
  formatHours,
  historyBehavior,
  shareRanking,
  type MachineStateInput,
} from "./history";

const H = 3_600_000;
const W = 24 * H;

/** A machine with `byStatus` in hours; recorded = sum of the known statuses, the rest no data. */
function m(name: string, hours: Record<number, number> | null): MachineStateInput {
  if (!hours) return { id: name, name, byStatus: null, recordedMs: 0 };
  const byStatus = new Map<number | null, number>();
  let recorded = 0;
  for (const [code, h] of Object.entries(hours)) {
    byStatus.set(Number(code), h * H);
    recorded += h * H;
  }
  byStatus.set(null, W - recorded);
  return { id: `ser-${name}`, name, byStatus, recordedMs: recorded };
}

describe("historyBehavior", () => {
  it("is null without any recorded state or with an empty window", () => {
    expect(historyBehavior([], W, "completa")).toBeNull();
    expect(historyBehavior([m("DCM 1", null), m("DCM 2", {})], W, "completa")).toBeNull();
    expect(historyBehavior([m("DCM 1", { 1: 24 })], 0, "completa")).toBeNull();
    expect(historyBehavior([m("DCM 1", { 1: 24 })], Number.NaN, "completa")).toBeNull();
  });

  it("ranks Fault by share of the recorded time, never of the window", () => {
    const b = historyBehavior(
      [m("DCM 1", { 1: 19, 3: 5 }), m("DCM 2", { 3: 12, 2: 12 }), m("DCM 3", { 1: 24 })],
      W,
      "completa",
    )!;
    expect(b.fault.code).toBe(FAULT);
    expect(b.fault.top.map((x) => [x.name, x.pct])).toEqual([
      ["DCM 2", 50],
      ["DCM 1", 21],
    ]);
    expect(b.fault.top[0].recordedMs).toBe(24 * H);
    expect(b.fault.top[0].ms).toBe(12 * H);
    // DCM 3 has no Fault: compared, but not listed
    expect(b.fault.withStatus).toBe(2);
    expect(b.fault.compared).toBe(3);
  });

  it("leaves out machines not in Symphony or without record, and counts them", () => {
    const b = historyBehavior(
      [m("DCM 1", { 3: 2, 1: 22 }), m("DCM 2", {}), m("DCM 9", null)],
      W,
      "completa",
    )!;
    expect(b.withData).toBe(1);
    expect(b.withoutData).toBe(1); // DCM 9 is not in Symphony: not "without record"
    expect(b.fault.top.map((x) => x.name)).toEqual(["DCM 1"]);
    expect(b.expectedMs).toBe(2 * W);
    expect(b.recordedMs).toBe(24 * H);
  });

  it("does not compare a short record with well-covered machines", () => {
    // DCM 2: 100 % Fault, but only 2 h recorded vs 24 h of the best one (< 50 %)
    const b = historyBehavior(
      [m("DCM 1", { 1: 20, 3: 4 }), m("DCM 2", { 3: 2 }), m("DCM 3", { 3: 12 })],
      W,
      "completa",
    )!;
    expect(b.notComparable).toBe(1);
    expect(b.fault.top.map((x) => x.name)).toEqual(["DCM 3", "DCM 1"]);
  });

  it("keeps a machine exactly at the comparability limit", () => {
    const half = 24 * COMPARABLE_MIN_SHARE;
    const b = historyBehavior([m("DCM 1", { 1: 24 }), m("DCM 2", { 3: half })], W, "completa")!;
    expect(b.notComparable).toBe(0);
    expect(b.fault.top.map((x) => x.name)).toEqual(["DCM 2"]);
  });

  it("ranks any status by the same rules (Offline = 0)", () => {
    const r = shareRanking(
      [m("DCM 1", { 0: 24 }), m("DCM 2", { 0: 6, 1: 18 }), m("DCM 3", { 1: 24 })],
      0,
    );
    expect(r.top.map((x) => [x.name, x.pct])).toEqual([
      ["DCM 1", 100],
      ["DCM 2", 25],
    ]);
  });

  it("carries the window as the coverage denominator", () => {
    expect(historyBehavior([m("DCM 1", { 1: 24 })], W, "completa")!.windowMs).toBe(W);
  });

  it("is not representative when the plant capture or the state record is incomplete", () => {
    const full = [m("DCM 1", { 1: 24 }), m("DCM 2", { 3: 24 })];
    expect(historyBehavior(full, W, "completa")!.representative).toBe(true);
    expect(historyBehavior(full, W, "parcial")!.representative).toBe(false);
    expect(historyBehavior(full, W, "insuficiente")!.representative).toBe(false);

    const partial = [m("DCM 1", { 1: 5 }), m("DCM 2", { 3: 5 })];
    const b = historyBehavior(partial, W, "completa")!;
    expect(b.stateLevel).toBe("insuficiente");
    expect(b.representative).toBe(false);
    expect(b.recordedMs).toBe(10 * H);
    expect(b.expectedMs).toBe(2 * W);
  });
});

describe("shareRanking", () => {
  it(`shows at most ${TOP_N} and counts the ties left out`, () => {
    const list = ["A", "B", "C", "D", "E"].map((n) => m(n, { 0: 24 }));
    list.push(m("F", { 0: 12, 1: 12 }));
    const r = shareRanking(list, 0);
    expect(r.top).toHaveLength(TOP_N);
    expect(r.top.map((x) => x.name)).toEqual(["A", "B", "C"]);
    expect(r.tiedBeyond).toBe(2); // D and E also 100 %; F (50 %) is not a tie
    expect(r.withStatus).toBe(6);
  });

  it("breaks ties by more recorded time, then by name (numeric)", () => {
    const r = shareRanking(
      [m("DCM 10", { 3: 6, 1: 6 }), m("DCM 9", { 3: 6, 1: 6 }), m("DCM 2", { 3: 10, 1: 10 })],
      FAULT,
    );
    expect(r.top.map((x) => x.name)).toEqual(["DCM 2", "DCM 9", "DCM 10"]);
    expect(r.tiedBeyond).toBe(0);
  });

  it("is empty when nobody recorded the status, and never divides by zero", () => {
    const r = shareRanking([m("DCM 1", { 1: 24 }), m("DCM 2", {}), m("DCM 3", null)], FAULT);
    expect(r.top).toEqual([]);
    expect(r.tiedBeyond).toBe(0);
    expect(r.withStatus).toBe(0);
    expect(r.compared).toBe(1);
    expect(shareRanking([], FAULT).top).toEqual([]);
  });
});

describe("coverageInsight", () => {
  it("does not rank when every machine has the same coverage", () => {
    // collector outage: 5 h for everybody, give or take a few minutes (< 1 point)
    const c = coverageInsight(
      [m("DCM 1", { 1: 5 }), m("DCM 2", { 1: 5.1 }), m("DCM 3", { 0: 4.95 })],
      W,
    );
    expect(c).toEqual({ kind: "uniform", pct: 21, machines: 3 });
  });

  it("ranks the least covered first when the spread is at least 1 point", () => {
    const c = coverageInsight(
      [m("DCM 1", { 1: 24 }), m("DCM 2", { 1: 6 }), m("DCM 3", { 1: 12 }), m("DCM 4", { 1: 23 })],
      W,
    );
    expect(c.kind).toBe("ranked");
    if (c.kind !== "ranked") return;
    expect(c.lowest.map((x) => [x.name, x.pct])).toEqual([
      ["DCM 2", 25],
      ["DCM 3", 50],
      ["DCM 4", 96],
    ]);
    expect(c.lowest[0].recordedMs).toBe(6 * H);
    expect(c.machines).toBe(4);
  });

  it("leaves out machines without record and handles an empty list", () => {
    expect(coverageInsight([m("DCM 1", {}), m("DCM 2", null)], W)).toEqual({
      kind: "uniform",
      pct: 0,
      machines: 0,
    });
    expect(coverageInsight([m("DCM 1", { 1: 24 })], 0)).toEqual({
      kind: "uniform",
      pct: 0,
      machines: 0,
    });
  });

  it("a single machine is never ranked against itself", () => {
    expect(coverageInsight([m("DCM 1", { 1: 12 })], W)).toEqual({
      kind: "uniform",
      pct: 50,
      machines: 1,
    });
  });
});

describe("formatHours", () => {
  it("writes minutes, one decimal under 10 h, whole hours above", () => {
    expect(formatHours(0)).toBe("0 min");
    expect(formatHours(-5)).toBe("0 min");
    expect(formatHours(45 * 60_000)).toBe("45 min");
    expect(formatHours(5 * H)).toBe("5 h");
    expect(formatHours(5.4 * H)).toBe("5.4 h");
    expect(formatHours(18.4 * H)).toBe("18 h");
    expect(formatHours(175 * H)).toBe("175 h");
  });
});
