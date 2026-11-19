import { describe, expect, it } from "vitest";
import {
  bucketsAligned,
  continuesState,
  daysBetween,
  lastClosedReportDay,
  missingReportDays,
  type LastState,
} from "./record";
import type { MachineStatus } from "../symphony/status";

const TZ = "America/Mexico_City"; // UTC-6, no DST

const machine = (over: {
  status?: number;
  mode?: number;
  dieId?: string | null;
  part?: string | null;
}) =>
  ({
    status: over.status ?? 1,
    mode: over.mode ?? 2,
    part: over.part ?? "C1",
    detail: { dieId: over.dieId ?? "2200-099-00" },
  }) as unknown as MachineStatus;

const last = (over: Partial<LastState> = {}): LastState => ({
  id: 1,
  until: new Date("2026-10-22T16:00:00Z"),
  status: 1,
  mode: 2,
  die_id: "2200-099-00",
  part: "C1",
  ...over,
});

describe("machine state intervals", () => {
  const oneMinuteLater = new Date("2026-10-22T16:01:00Z");

  it("extends the interval while nothing changes", () => {
    expect(continuesState(last(), machine({}), oneMinuteLater)).toBe(true);
  });

  it("opens a new interval on any change of status, mode, die or part", () => {
    expect(continuesState(last(), machine({ status: 3 }), oneMinuteLater)).toBe(false);
    expect(continuesState(last(), machine({ mode: 0 }), oneMinuteLater)).toBe(false);
    expect(continuesState(last(), machine({ dieId: "2200-220-00" }), oneMinuteLater)).toBe(false);
    expect(continuesState(last(), machine({ part: "C2" }), oneMinuteLater)).toBe(false);
  });

  it("opens a new interval after a gap in collection (unknown time is not filled in)", () => {
    expect(continuesState(last(), machine({}), new Date("2026-10-22T16:10:00Z"))).toBe(false);
    expect(continuesState(null, machine({}), oneMinuteLater)).toBe(false);
  });
});

describe("hour alignment with the service's clock", () => {
  it("writes only when the hours agree and away from the hour boundary", () => {
    expect(bucketsAligned(10, new Date("2026-10-22T16:30:00Z"), TZ)).toBe(true); // 10:30 plant
    expect(bucketsAligned(9, new Date("2026-10-22T16:30:00Z"), TZ)).toBe(false);
    expect(bucketsAligned(10, new Date("2026-10-22T16:00:30Z"), TZ)).toBe(false); // 10:00
    expect(bucketsAligned(10, new Date("2026-10-22T16:59:00Z"), TZ)).toBe(false); // 10:59
  });
});

describe("stoppage report days", () => {
  it("yesterday is closed after 6:30, otherwise the day before", () => {
    expect(lastClosedReportDay(new Date("2026-10-22T12:31:00Z"), TZ)).toBe("2026-10-21"); // 6:31
    expect(lastClosedReportDay(new Date("2026-10-22T12:00:00Z"), TZ)).toBe("2026-10-20"); // 6:00
    expect(lastClosedReportDay(new Date("2026-10-22T05:00:00Z"), TZ)).toBe("2026-10-20"); // 23:00 the 21st
  });

  it("lists days inclusively, across months", () => {
    expect(daysBetween("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
  });
});

describe("missingReportDays", () => {
  it("finds every unsaved day of the window, not only the last three (outage of 23/10)", () => {
    const saved = new Set(["2026-10-20", "2026-10-21", "2026-10-22", "2026-10-24", "2026-10-25"]);
    expect(missingReportDays(saved, "2026-10-26", 31)).toContain("2026-10-23");
    expect(missingReportDays(saved, "2026-10-26", 31)).toContain("2026-10-26");
  });

  it("never asks again for a saved day (idempotent)", () => {
    const saved = new Set(["2026-10-24", "2026-10-25", "2026-10-26"]);
    expect(missingReportDays(saved, "2026-10-26", 3)).toEqual([]);
  });
});
