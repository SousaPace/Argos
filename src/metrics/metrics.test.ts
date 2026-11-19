import { describe, expect, it } from "vitest";
import { hourStarts, hourlyTotals, type HourRow } from "./hourly";
import { NOT_CAPTURED, machineUniverse } from "./machines";
import { captureLevel, compareSources } from "./quality";
import { dailyAverage, reconcileDay } from "./report-days";

const H = 3_600_000;
// 2026-10-22 06:00 in Mexico City (UTC−6, no daylight saving) = 12:00Z
const DAY6 = Date.parse("2026-10-22T12:00:00Z");
const opts = { timeZone: "America/Mexico_City", window: "horas de reloj", now: DAY6 + 48 * H };
const row = (ser: string, h: number, shots: number, scrap = 0): HourRow => ({
  ser,
  hour: DAY6 + h * H,
  shots,
  scrap,
});

describe("hourlyTotals — aggregation", () => {
  it("scrap rate is Σscrap ÷ Σshots, not the average of each machine's rate", () => {
    // A: 10 % of 1000 shots; B: 50 % of 10 shots. Average of rates would say 30 %.
    const { totals } = hourlyTotals(
      [row("A", 0, 1000, 100), row("B", 0, 10, 5)],
      ["A", "B"],
      DAY6,
      DAY6 + H,
      opts,
    );
    expect(totals.value.scrapRate).toBeCloseTo(105 / 1010);
  });

  it("a recovered hour (scrap unknown) adds shots but stays out of the scrap rate", () => {
    const { totals, issues } = hourlyTotals(
      [row("A", 0, 100, 10), { ser: "A", hour: DAY6 + H, shots: 900, scrap: null }],
      ["A"],
      DAY6,
      DAY6 + 2 * H,
      opts,
    );
    expect(totals.value).toMatchObject({ shots: 1000, scrap: 10, scrapShots: 100 });
    expect(totals.value.scrapRate).toBeCloseTo(0.1);
    expect(totals.capture.capturedMachineHours).toBe(2);
    expect(issues).toEqual([]);
  });
});

describe("hourlyTotals — capture per expected machine-hour", () => {
  it("a missing hour is uncaptured (unknown), never 0; a saved 0-shot hour is captured", () => {
    const rows = [
      row("A", 0, 100),
      row("A", 1, 0),
      /* A hour 2 missing */ row("B", 0, 50),
      row("B", 1, 50),
      row("B", 2, 50),
    ];
    const { totals } = hourlyTotals(rows, ["A", "B"], DAY6, DAY6 + 3 * H, opts);
    expect(totals.capture.expectedMachineHours).toBe(6);
    expect(totals.capture.capturedMachineHours).toBe(5);
    expect(totals.capture.missing).toEqual([{ ser: "A", hours: 1 }]);
    expect(totals.value.shots).toBe(250);
    expect(captureLevel(totals.capture)).toBe("parcial");
  });

  it("a machine of the universe with no row at all lowers coverage instead of vanishing", () => {
    const { totals } = hourlyTotals([row("A", 0, 10)], ["A", "DCM47"], DAY6, DAY6 + H, opts);
    expect(totals.capture.coverage).toBe(0.5);
    expect(totals.capture.missing).toEqual([{ ser: "DCM47", hours: 1 }]);
  });

  it("flags hours still in progress", () => {
    const { totals } = hourlyTotals([], ["A"], DAY6, DAY6 + 3 * H, {
      ...opts,
      now: DAY6 + 2.5 * H,
    });
    expect(totals.capture.inProgressHours).toBe(1);
  });

  it("keeps the provenance: source, period, window and machines", () => {
    const { totals } = hourlyTotals([], ["A", "B"], DAY6, DAY6 + H, opts);
    expect(totals.provenance).toMatchObject({
      source: "symphony.live.hourly",
      from: "2026-10-22T12:00:00.000Z",
      timeZone: "America/Mexico_City",
      machines: ["A", "B"],
    });
    expect(totals.semantics.status).toBe("pending"); // scrap meaning not confirmed
  });
});

describe("hourlyTotals — validations", () => {
  it("counts a duplicate row once and reports it", () => {
    const { totals, issues } = hourlyTotals(
      [row("A", 0, 100), row("A", 0, 100)],
      ["A"],
      DAY6,
      DAY6 + H,
      opts,
    );
    expect(totals.value.shots).toBe(100);
    expect(issues).toContainEqual({ kind: "duplicate", ser: "A", hour: DAY6 });
  });

  it("reports negatives, scrap above shots, counter jumps and unknown machines", () => {
    const { issues } = hourlyTotals(
      [row("A", 0, -1), row("A", 1, 5, 9), row("A", 2, 5000), row("ZZ", 0, 1)],
      ["A"],
      DAY6,
      DAY6 + 3 * H,
      { ...opts, ceiling: 400 },
    );
    expect(issues.map((i) => i.kind).sort()).toEqual(
      ["above_ceiling", "negative", "scrap_over_shots", "unknown_machine"].sort(),
    );
  });
});

describe("time zone", () => {
  it("a production day 6:00→6:00 in Mexico City is exactly 24 clock hours, crossing midnight", () => {
    const hours = hourStarts(DAY6, DAY6 + 24 * H);
    expect(hours).toHaveLength(24);
    expect(new Date(hours[18]).toISOString()).toBe("2026-10-23T06:00:00.000Z"); // 00:00 local
  });

  it("a window starting mid-hour counts the hours that start inside it", () => {
    expect(hourStarts(DAY6 + 0.5 * H, DAY6 + 3 * H)).toHaveLength(2);
  });
});

describe("machineUniverse", () => {
  const u = machineUniverse([
    { ser: "DCM51", name: "DCM 51" },
    { ser: "DA6005", name: "DCM 51" },
    { ser: "DCM47", name: "DCM 47" },
    { ser: "DCM47", name: "DCM 47" },
  ]);

  it("keeps productive machines that are not on the map (DCM 47)", () => {
    expect(u.find((m) => m.ser === "DCM47")).toMatchObject({ slot: null, duplicateOf: null });
  });

  it("keeps and flags Symphony's duplicate DCM 51 entry, and lists each serial once", () => {
    expect(u.filter((m) => m.ser === "DCM47")).toHaveLength(1);
    expect(u.find((m) => m.ser === "DA6005")?.duplicateOf).toBe("DCM51");
  });

  it("names the floor machines Symphony does not capture", () => {
    expect(NOT_CAPTURED.sort()).toEqual(["DCM 32", "DCM 33", "DCM 36"]);
  });
});

describe("dailyAverage — Stoppage Report days", () => {
  const all = ["2026-09-12", "2026-09-13", "2026-09-14", "2026-09-15", "2026-09-16"];
  const days = [
    { day: "2026-09-12", shots: 9000, machines: 12 },
    { day: "2026-09-13", shots: 0, machines: 0 }, // report came back empty
    { day: "2026-09-14", shots: 0, machines: 0 },
    { day: "2026-09-16", shots: 15000, machines: 18 },
  ];

  it("leaves empty-report days out of the average until the plant confirms them", () => {
    const a = dailyAverage(days, all);
    expect(a.perProductionDay).toBe(12000); // not 24000 / 4 = 6000
    expect(a.unconfirmedDays).toEqual(["2026-09-13", "2026-09-14"]);
  });

  it("lists days never fetched as missing, not as zero", () => {
    expect(dailyAverage(days, all).missingDays).toEqual(["2026-09-15"]);
  });
});

describe("source agreement", () => {
  it("real 2026-10-22: hourly 19,296 vs Stoppage Report 19,301 agree (−0.03 %)", () => {
    const a = reconcileDay(19296, 1, 19301);
    expect(a.status).toBe("agrees");
  });

  it("does not compare a day the hourly history does not fully cover", () => {
    expect(reconcileDay(11047, 16 / 24, 16921).status).toBe("not_compared");
  });

  it("flags a difference above 0.1 %", () => {
    expect(compareSources(1000, 1010, "symphony.stoppage_report").status).toBe("differs");
  });
});
