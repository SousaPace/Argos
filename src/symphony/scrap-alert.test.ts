import { describe, expect, it } from "vitest";
import { scrapAlert } from "./scrap-alert";
import type { MachineStatus } from "./status";

const zeros = (n: number) => new Array<number>(n).fill(0);

/** A machine at 16:xx (shift 15–23): index 0 = 16:00 hour, 1 = 15:00, 2 = 14:00 (last shift). */
function machine(shots: number[], scrap: number[]): MachineStatus {
  const hourly = (v: number[]) => [...v, ...zeros(24 - v.length)];
  return {
    ser: "X",
    name: "DCM X",
    status: 1,
    mode: 0,
    cycleTime: 0,
    perf: 0,
    lastShot: null,
    part: null,
    partName: null,
    detail: {
      make: null,
      model: null,
      shotCount: 0,
      dieId: null,
      customer: null,
      avgCycleTime: 0,
      standardPerHour: 0,
      quality: 0,
      oee: 0,
      ok: 0,
      outOfProcess: 0,
      faulted: 0,
      hourlyShots: hourly(shots),
      hourlyScrap: hourly(scrap),
      hourlyStartup: zeros(24),
      dailyShots: zeros(10),
      dailyScrap: zeros(10),
    },
  };
}

describe("scrapAlert (current shift, ≥ 20 % with ≥ 20 shots)", () => {
  it("flags exactly at 20 % once the shift has 20 shots", () => {
    expect(scrapAlert(machine([10, 10], [2, 2]), 16)).toEqual({ scrap: 4, total: 20, rate: 0.2 });
  });

  it("does not flag below 20 %", () => {
    expect(scrapAlert(machine([10, 10], [2, 1]), 16)).toBeNull();
  });

  it("does not flag under 20 shots, however high the rate", () => {
    expect(scrapAlert(machine([10, 9], [10, 9]), 16)).toBeNull();
  });

  it("only counts the current shift, not the last one", () => {
    // 14:00 belongs to the 7–15 shift: its scrap is ignored
    expect(scrapAlert(machine([15, 15, 100], [0, 0, 100]), 16)).toBeNull();
  });
});
