import { describe, expect, it } from "vitest";
import { currentShiftIndex, shiftCounts, shiftHours, shiftLabel, shiftTarget } from "./shifts";

// DCM 1 as the screen returned it on 2026-10-22 at 8 am; its panel showed Last 544 / This 103.
const DCM1_HOURLY = [
  0, 103, 112, 116, 59, 0, 2, 116, 116, 23, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6,
];
const NO_SCRAP = new Array(24).fill(0);

describe("shift counts (same math as the DCM screen)", () => {
  it("matches what the screen showed for DCM 1", () => {
    const { last, current } = shiftCounts(DCM1_HOURLY, NO_SCRAP, 8);
    expect(last.total).toBe(544);
    expect(current.total).toBe(103);
    expect(shiftLabel(last.shift)).toBe("11:00pm - 7:00am");
    expect(shiftLabel(current.shift)).toBe("7:00am - 3:00pm");
  });

  it("finds the overnight shift on both sides of midnight", () => {
    expect(currentShiftIndex(23)).toBe(0);
    expect(currentShiftIndex(2)).toBe(0);
    expect(currentShiftIndex(7)).toBe(1);
    expect(currentShiftIndex(15)).toBe(2);
  });

  it("splits scrap out of the good count", () => {
    const shots = [10, 20, ...new Array(22).fill(0)];
    const scrap = [1, 4, ...new Array(22).fill(0)];
    const { current } = shiftCounts(shots, scrap, 8); // shift started at 7 → indexes 1 and 0
    expect(current).toMatchObject({ total: 30, scrap: 5, good: 25 });
  });

  it("first hour of a shift: last shift is the full previous 8 hours", () => {
    const shots = Array.from({ length: 24 }, (_, i) => i); // value = hours ago
    const { last, current } = shiftCounts(shots, NO_SCRAP, 15);
    expect(current.total).toBe(0);
    expect(last.total).toBe(1 + 2 + 3 + 4 + 5 + 6 + 7 + 8);
  });

  it("shift target = Σ standard/h × hours of the shift (overnight wraps)", () => {
    expect(shiftHours({ start: 23, end: 7 })).toBe(8);
    expect(shiftHours({ start: 7, end: 15 })).toBe(8);
    expect(shiftTarget(1195, { start: 23, end: 7 })).toBe(9560);
  });
});
