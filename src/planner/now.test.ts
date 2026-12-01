import { describe, expect, it } from "vitest";
import { DAY_MS, dayStart } from "./calendar";
import { fmtClock, plantWallClock, weekFraction } from "./now";

const MX = "America/Mexico_City";

describe("plantWallClock", () => {
  it("writes the plant's local fields as UTC (Mexico City is UTC−6 all year since 2022)", () => {
    const wall = plantWallClock(new Date("2026-12-01T18:30:45Z"), MX);
    expect(wall).toBe(Date.UTC(2026, 11, 1, 12, 30));
    expect(fmtClock(wall)).toBe("12:30");
  });

  it("changes day at the plant's midnight, not at UTC's", () => {
    // 05:59 UTC on Dec 2 is still Dec 1, 23:59 in the plant
    expect(plantWallClock(new Date("2026-12-02T05:59:00Z"), MX)).toBe(Date.UTC(2026, 11, 1, 23, 59));
    // 06:00 UTC is 00:00 of Dec 2 (never "24:00" of Dec 1)
    expect(plantWallClock(new Date("2026-12-02T06:00:00Z"), MX)).toBe(dayStart("2026-12-02"));
  });

  it("follows the zone's daylight saving when it has one (never assumed)", () => {
    const NY = "America/New_York";
    // July: UTC−4; December: UTC−5
    expect(fmtClock(plantWallClock(new Date("2026-07-01T16:00:00Z"), NY))).toBe("12:00");
    expect(fmtClock(plantWallClock(new Date("2026-12-01T17:00:00Z"), NY))).toBe("12:00");
    // Mexico City has no DST: the same UTC hour gives the same local hour in both seasons
    expect(fmtClock(plantWallClock(new Date("2026-07-01T18:00:00Z"), MX))).toBe("12:00");
    expect(fmtClock(plantWallClock(new Date("2026-12-01T18:00:00Z"), MX))).toBe("12:00");
  });
});

describe("weekFraction", () => {
  const monday = dayStart("2026-11-30");

  it("is 0 at Monday 00:00 and grows linearly over the 7 days", () => {
    expect(weekFraction(monday, monday)).toBe(0);
    expect(weekFraction(monday + DAY_MS + 12 * 3_600_000, monday)).toBeCloseTo(1.5 / 7);
  });

  it("covers Sunday (the off day still has its place on the grid)", () => {
    const sundayNoon = dayStart("2026-12-06") + 12 * 3_600_000;
    expect(weekFraction(sundayNoon, monday)).toBeCloseTo(6.5 / 7);
  });

  it("is null outside the week: before it, at the next Monday 00:00 and after it", () => {
    expect(weekFraction(monday - 1, monday)).toBeNull();
    expect(weekFraction(monday + 7 * DAY_MS, monday)).toBeNull();
    expect(weekFraction(dayStart("2026-12-15"), monday)).toBeNull();
  });

  it("is null for invalid input instead of drawing a line at NaN", () => {
    expect(weekFraction(Number.NaN, monday)).toBeNull();
    expect(weekFraction(monday, Number.NaN)).toBeNull();
  });
});
