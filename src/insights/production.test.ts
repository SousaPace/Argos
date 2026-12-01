import { describe, expect, it } from "vitest";
import type { MachineStatus } from "@/symphony/status";
import {
  activity,
  atStandard,
  dayElapsed,
  elapsedInPeriod,
  elapsedLabel,
  goalProgress,
  pctLabel,
  performancePct,
  readMinute,
  share,
  shiftElapsed,
} from "./production";

const zeros = (n: number) => new Array<number>(n).fill(0);

function machine(status: number, ok = 0, outOfProcess = 0, faulted = 0): MachineStatus {
  return {
    ser: "X",
    name: "DCM X",
    status,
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
      ok,
      outOfProcess,
      faulted,
      hourlyShots: zeros(24),
      hourlyScrap: zeros(24),
      hourlyStartup: zeros(24),
      dailyShots: zeros(10),
      dailyScrap: zeros(10),
    },
  };
}

describe("share / pctLabel", () => {
  it("divides with a positive denominator", () => {
    expect(share(1919, 9332)).toBeCloseTo(0.2056, 4);
    expect(pctLabel(share(1919, 9332))).toBe("21 %");
  });
  it("is null (never 0) without a denominator", () => {
    expect(share(5, 0)).toBeNull();
    expect(share(0, 0)).toBeNull();
    expect(share(5, -3)).toBeNull();
    expect(share(5, Number.NaN)).toBeNull();
    expect(share(Number.POSITIVE_INFINITY, 4)).toBeNull();
    expect(pctLabel(null)).toBe("—");
  });
  it("keeps a real zero", () => {
    expect(share(0, 10)).toBe(0);
    expect(pctLabel(0)).toBe("0 %");
  });
});

describe("goalProgress", () => {
  it("compares the count with its target", () => {
    expect(goalProgress(3580, 36552)).toEqual({
      done: 3580,
      target: 36552,
      fraction: 3580 / 36552,
      fill: 3580 / 36552,
    });
  });
  it("caps the bar fill at the target but keeps the real fraction", () => {
    const g = goalProgress(150, 100);
    expect(g.fraction).toBe(1.5);
    expect(g.fill).toBe(1);
  });
  it("has no fraction without a target (0, negative, NaN)", () => {
    for (const t of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const g = goalProgress(10, t);
      expect(g.target).toBeNull();
      expect(g.fraction).toBeNull();
      expect(g.fill).toBe(0);
    }
  });
  it("treats a missing count as nothing done, not as a negative", () => {
    expect(goalProgress(Number.NaN, 100).done).toBe(0);
    expect(goalProgress(-5, 100).fraction).toBe(0);
  });
});

describe("elapsedInPeriod", () => {
  it("production day 6:00–6:00 at 9:39 is ~15 %", () => {
    const e = dayElapsed(9, 39)!;
    expect(e.hours).toBeCloseTo(3.65, 5);
    expect(e.fraction).toBeCloseTo(3.65 / 24, 5);
    expect(e.granularity).toBe("minute");
  });
  it("counts only completed hours without minutes", () => {
    const e = dayElapsed(9, null)!;
    expect(e.hours).toBe(3);
    expect(e.granularity).toBe("hour");
  });
  it("starts at 0 on the period's first hour", () => {
    expect(dayElapsed(6, null)!.fraction).toBe(0);
    expect(dayElapsed(6, 0)!.fraction).toBe(0);
  });
  it("wraps past midnight (5:30 is the last hour of the production day)", () => {
    const e = dayElapsed(5, 30)!;
    expect(e.hours).toBeCloseTo(23.5, 5);
  });
  it("overnight shift 23:00–7:00", () => {
    const night = { start: 23, end: 7 };
    expect(shiftElapsed(night, 23, 0)!.fraction).toBe(0);
    expect(shiftElapsed(night, 3, 0)!.fraction).toBe(0.5);
    expect(shiftElapsed(night, 6, 59)!.fraction).toBeLessThan(1);
  });
  it("day shift 7:00–15:00 at 9:39 is ~33 %", () => {
    expect(shiftElapsed({ start: 7, end: 15 }, 9, 39)!.fraction).toBeCloseTo(2.65 / 8, 5);
  });
  it("never exceeds the period (hour outside the shift)", () => {
    expect(shiftElapsed({ start: 7, end: 15 }, 20, 0)!.fraction).toBe(1);
  });
  it("ignores invalid minutes and returns null for an invalid hour or period", () => {
    expect(dayElapsed(9, 75)!.granularity).toBe("hour");
    expect(dayElapsed(9, Number.NaN)!.granularity).toBe("hour");
    expect(dayElapsed(24, 0)).toBeNull();
    expect(dayElapsed(-1, 0)).toBeNull();
    expect(dayElapsed(9.5, 0)).toBeNull();
    expect(elapsedInPeriod(6, 0, 9, 0)).toBeNull();
  });
});

describe("elapsedLabel", () => {
  it("with minutes", () => {
    expect(elapsedLabel(dayElapsed(9, 39), "día", 9, 39)).toBe("transcurrido 15 % del día (09:39)");
  });
  it("hour granularity says so", () => {
    expect(elapsedLabel(dayElapsed(9, null), "turno", 9, null)).toBe(
      "hora actual 9 · transcurrido 13 % del turno (horas completas)",
    );
  });
  it("without elapsed time", () => {
    expect(elapsedLabel(null, "día", 30, null)).toMatch(/^sin hora/);
  });
});

describe("readMinute", () => {
  const tz = "America/Mexico_City"; // UTC-6 all year since 2022
  it("gives the minute when the read is in the feed's hour", () => {
    expect(readMinute("2026-12-01T15:39:22Z", tz, 9)).toBe(39);
  });
  it("null when the read is in another hour than the feed", () => {
    expect(readMinute("2026-12-01T16:01:00Z", tz, 9)).toBeNull();
  });
  it("midnight is hour 0", () => {
    expect(readMinute("2026-12-01T06:05:00Z", tz, 0)).toBe(5);
  });
  it("null for an invalid date or time zone", () => {
    expect(readMinute("not a date", tz, 9)).toBeNull();
    expect(readMinute("2026-12-01T15:39:22Z", "Not/AZone", 9)).toBeNull();
  });
});

describe("activity", () => {
  it("partitions the universe by shots in the past hour, Offline inside each part", () => {
    const a = activity([
      machine(1, 10), // OK with shots
      machine(1), // OK without shots: not producing
      machine(0), // Offline, no shots
      machine(0, 0, 0, 2), // Offline after shooting (faulted shots count)
      machine(3, 0, 4), // Fault with out-of-process shots
    ]);
    expect(a).toEqual({
      total: 5,
      withShots: 3,
      withoutShots: 2,
      withoutShotsOffline: 1,
      withShotsOffline: 1,
    });
    expect(a.withShots + a.withoutShots).toBe(a.total);
  });
  it("empty feed", () => {
    expect(activity([])).toEqual({
      total: 0,
      withShots: 0,
      withoutShots: 0,
      withoutShotsOffline: 0,
      withShotsOffline: 0,
    });
  });
});

describe("performance class", () => {
  it("at or above the standard on the percent shown", () => {
    expect(atStandard(1.07)).toBe(true);
    expect(atStandard(1)).toBe(true);
    expect(atStandard(0.996)).toBe(true); // reads "100 %"
    expect(atStandard(0.994)).toBe(false); // reads "99 %"
    expect(atStandard(0)).toBe(false);
  });
  it("no class for a missing value", () => {
    expect(performancePct(Number.NaN)).toBeNull();
    expect(atStandard(Number.NaN)).toBe(false);
  });
});
