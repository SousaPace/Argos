import { describe, expect, it } from "vitest";
import { addDays, mondayOf, weekPlan, type DayTotal } from "./analytics";

const MON = "2026-10-26";

/** 8 weeks before MON where every Monday made 100 and every other day 50. */
const baseline: DayTotal[] = Array.from({ length: 56 }, (_, i) => {
  const day = addDays(MON, -56 + i);
  return { day, shots: mondayOf(day) === day ? 100 : 50 };
});

describe("weekPlan", () => {
  it("finds the Monday of any day of the week", () => {
    expect(mondayOf("2026-10-29")).toBe(MON);
    expect(mondayOf("2026-11-01")).toBe(MON); // Sunday belongs to the week that started Monday
    expect(mondayOf(MON)).toBe(MON);
  });

  it("plans Monday–Sunday from the 8 weeks before Monday, the same any day of the week", () => {
    const plan = weekPlan(MON, baseline, [], [], { day: "2026-10-29", shots: 10 });
    expect(plan.map((d) => d.day)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(MON, i)));
    expect(plan.map((d) => d.expected)).toEqual([100, 50, 50, 50, 50, 50, 50]);
  });

  it("puts what really happened next to the plan, by kind of day", () => {
    const plan = weekPlan(
      MON,
      baseline,
      [{ day: "2026-10-26", shots: 90 }],
      [{ day: "2026-10-28", shots: 40 }],
      { day: "2026-10-29", shots: 12 },
    );
    expect(plan.map((d) => [d.state, d.actual])).toEqual([
      ["closed", 90],
      ["missing", null], // Tuesday: before the last known day but no data
      ["pending", 40],
      ["today", 12],
      ["future", null],
      ["future", null],
      ["future", null],
    ]);
  });
});
