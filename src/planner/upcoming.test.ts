import { describe, expect, it } from "vitest";
import type { Planned, PlannerOrder } from "./schedule";
import { machineKey, upcomingMoldChanges } from "./upcoming";

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 1, 10, 0);

function p(id: number, dieId: string | null, start: number | null, end: number | null): Planned {
  const order: PlannerOrder = {
    id,
    partNumber: `P${id}`,
    dieId,
    quantity: 100,
    urgency: "media",
    dueDate: null,
    machine: "DCM 1",
    startOn: null,
    startTime: null,
    seq: id,
    note: null,
    splitGroup: null,
    shopOrder: null,
  };
  return {
    order,
    rate: null,
    start,
    end,
    hours: null,
    problem: start === null ? "El molde X no tiene tiros por hora" : null,
    late: false,
  };
}

describe("upcomingMoldChanges", () => {
  it("skips the order on the mounted mold and lists the next different one", () => {
    const plans = new Map([["DCM 1", [p(1, "A", NOW - 5 * H, NOW + 2 * H), p(2, "B", NOW + 2 * H, NOW + 9 * H)]]]);
    const r = upcomingMoldChanges(plans, new Map([["DCM 1", "A"]]), NOW);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ machine: "DCM 1", fromDie: "A", toDie: "B", orderId: 2, overdue: false });
  });

  it("skips orders already over", () => {
    const plans = new Map([["DCM 1", [p(1, "B", NOW - 9 * H, NOW - H), p(2, "C", NOW + H, NOW + 3 * H)]]]);
    expect(upcomingMoldChanges(plans, new Map([["DCM 1", "A"]]), NOW)[0].toDie).toBe("C");
  });

  it("marks a change whose start already passed as overdue (mold still not mounted)", () => {
    const plans = new Map([["DCM 1", [p(1, "B", NOW - H, NOW + 5 * H)]]]);
    expect(upcomingMoldChanges(plans, new Map([["DCM 1", "A"]]), NOW)[0].overdue).toBe(true);
  });

  it("nothing when every pending order uses the mounted mold", () => {
    const plans = new Map([["DCM 1", [p(1, "a ", NOW, NOW + H)]]]);
    expect(upcomingMoldChanges(plans, new Map([["DCM 1", "A"]]), NOW)).toEqual([]);
  });

  it("unknown mounted mold: lists the next order with fromDie null", () => {
    const plans = new Map([["DCM 1", [p(1, "A", NOW + H, NOW + 2 * H)]]]);
    const r = upcomingMoldChanges(plans, new Map(), NOW);
    expect(r[0]).toMatchObject({ fromDie: null, toDie: "A" });
  });

  it("leaves out a machine whose next change has no date; sorts by start, then machine", () => {
    const plans = new Map([
      ["DCM 9", [p(1, "B", null, null)]],
      ["DCM 12", [p(2, "C", NOW + 30 * H, NOW + 40 * H)]],
      ["DCM 3", [p(3, "D", NOW + 2 * H, NOW + 3 * H)]],
      ["DCM 5", [p(4, "E", NOW + 2 * H, NOW + 3 * H)]],
    ]);
    const r = upcomingMoldChanges(plans, new Map(), NOW);
    expect(r.map((x) => x.machine)).toEqual(["DCM 3", "DCM 5", "DCM 12"]);
  });

  it("an order on the mounted mold followed by an undated change: nothing listed", () => {
    const plans = new Map([["DCM 1", [p(1, "A", NOW - H, NOW + H), p(2, "B", null, null)]]]);
    expect(upcomingMoldChanges(plans, new Map([["DCM 1", "A"]]), NOW)).toEqual([]);
  });

  it("matches machine names regardless of spacing", () => {
    expect(machineKey("dcm  7")).toBe("DCM 7");
    const plans = new Map([["DCM 7", [p(1, "A", NOW + H, NOW + 2 * H)]]]);
    expect(upcomingMoldChanges(plans, new Map([[machineKey("DCM7"), "A"]]), NOW)).toEqual([]);
  });
});
