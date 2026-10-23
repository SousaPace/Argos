import { describe, expect, it } from "vitest";
import {
  addDays,
  forecastDays,
  machineChanges,
  movingAverage,
  periodChange,
  projectDay,
  projectDayByShifts,
  shiftFractionsLeft,
  sumForecast,
  trendPer30Days,
  weekday,
  weekdayStats,
} from "./analytics";

const series = (start: string, shots: number[]) =>
  shots.map((s, i) => ({ day: addDays(start, i), shots: s }));

describe("history analytics", () => {
  it("knows the weekday of a production day", () => {
    expect(weekday("2026-10-22")).toBe(4); // Thursday
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
  });

  it("moving average waits for a full window", () => {
    expect(movingAverage([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3]);
  });

  it("weekday averages count days without production as 0", () => {
    // two weeks starting Monday 2026-10-05: Mon 100/200, Sunday 0/0
    const days = series("2026-10-05", [100, 10, 10, 10, 10, 10, 0, 200, 10, 10, 10, 10, 10, 0]);
    const stats = weekdayStats(days);
    expect(stats[1]).toMatchObject({ mean: 150, days: 2 });
    expect(stats[1].sd).toBeCloseTo(70.71, 1);
    expect(stats[0]).toMatchObject({ mean: 0, sd: 0, days: 2 });
  });

  it("forecasts future days from the same weekday, band never below 0", () => {
    const stats = weekdayStats(
      series("2026-10-05", [100, 10, 10, 10, 10, 10, 0, 200, 10, 10, 10, 10, 10, 0]),
    );
    const [mon, sun] = forecastDays(stats, ["2026-10-19", "2026-10-25"]);
    expect(mon.expected).toBe(150);
    expect(mon.low).toBeCloseTo(79.29, 1);
    expect(sun).toMatchObject({ expected: 0, low: 0, high: 0 });
  });

  it("adds forecasts: expected sums, band in quadrature", () => {
    const f = sumForecast([
      { day: "a", expected: 100, low: 70, high: 130 },
      { day: "b", expected: 100, low: 60, high: 140 },
    ]);
    expect(f.expected).toBe(200);
    expect(f.high - f.expected).toBeCloseTo(50, 5); // sqrt(30² + 40²)
  });

  it("projects a day in progress at the recent hourly pace", () => {
    expect(projectDay(1000, [100, 120, 110], 10)).toBe(2100);
    expect(projectDay(1000, [100], -1)).toBe(1000);
  });

  it("trend slope per 30 days and period change", () => {
    const rising = series(
      "2026-01-01",
      Array.from({ length: 60 }, (_, i) => 1000 + i * 10),
    );
    expect(trendPer30Days(rising)).toBeCloseTo(300, 5);
    expect(periodChange(series("2026-01-01", [10, 10, 20, 20]), 2)).toBe(1);
    expect(periodChange(series("2026-01-01", [10]), 2)).toBeNull();
  });

  it("ranks machines by their change in shots per day, not by % (small bases explode)", () => {
    const ranked = machineChanges([
      { ser: "A", name: "DCM A", recentAvg: 500, baselineAvg: 1000 }, // -500/day, -50 %
      { ser: "B", name: "DCM B", recentAvg: 1200, baselineAvg: 1000 }, // +200/day
      { ser: "S", name: "DCM S", recentAvg: 80, baselineAvg: 10 }, // +70/day but +700 %
      { ser: "C", name: "DCM C", recentAvg: 10, baselineAvg: 0 }, // no baseline: out
    ]);
    expect(ranked.map((r) => r.ser)).toEqual(["A", "S", "B"]);
    expect(ranked[0].change).toBe(-0.5);
  });

  it("projects a day by its usual shift pattern", () => {
    // 10 h after 6:00 = 16:00: shift 1 done, shift 2 (14:30–22:30) has 6.5 of 8 h left, shift 3 all
    const left = shiftFractionsLeft(10);
    expect(left).toEqual([0, 6.5 / 8, 1]);
    expect(projectDayByShifts(9000, [6000, 4800, 4000], left)).toBe(9000 + 3900 + 4000);
    expect(shiftFractionsLeft(0)).toEqual([1, 1, 1]);
    expect(shiftFractionsLeft(24)).toEqual([0, 0, 0]);
  });
});
