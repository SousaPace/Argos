import { describe, expect, it } from "vitest";
import type { Alert, AlertSummary } from "@/alerts/alerts";
import { production } from "@/symphony/production";
import type { MachineFeed, MachineStatus } from "@/symphony/status";
import {
  alertLine,
  alertsBySerial,
  byMachineNumber,
  machineNumber,
  mapTag,
  plantSummary,
  share,
} from "./map";

const zeros = (n: number) => new Array<number>(n).fill(0);

function machine(ser: string, over: Partial<MachineStatus["detail"]> = {}): MachineStatus {
  return {
    ser,
    name: ser.replace("DCM", "DCM "),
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
      hourlyShots: zeros(24),
      hourlyScrap: zeros(24),
      hourlyStartup: zeros(24),
      dailyShots: zeros(10),
      dailyScrap: zeros(10),
      ...over,
    },
  };
}

function feed(
  machines: MachineStatus[],
  plant: { shots?: number[]; scrap?: number[]; yesterday?: number } = {},
): MachineFeed {
  const fill = (v: number[] = []) => [...v, ...zeros(24 - v.length)];
  return {
    hour: 2,
    machines,
    plant: {
      hourlyShots: fill(plant.shots),
      hourlyScrap: fill(plant.scrap),
      hourlyStartup: zeros(24),
      dailyShots: [0, plant.yesterday ?? 0, ...zeros(8)],
      dailyScrap: zeros(10),
      dailyStartup: zeros(10),
      avgPerformance: 0,
      avgQuality: 0,
      avgOee: 0,
    },
  };
}

function alert(over: Partial<Alert> & Pick<Alert, "ser" | "kind" | "severity">): Alert {
  return {
    key: `${over.kind}:${over.ser}`,
    name: over.ser.replace("DCM", "DCM "),
    title: "t",
    detail: "d",
    impact: 0,
    minutes: null,
    ...over,
  };
}

const summary = (alerts: Alert[]): AlertSummary => ({
  alerts,
  critical: alerts.filter((a) => a.severity === "critical").length,
  warning: alerts.filter((a) => a.severity === "warning").length,
  noData: 0,
  feedDown: false,
});

describe("share", () => {
  it("divides, and is null (never 0) when there is nothing to divide by", () => {
    expect(share(25, 100)).toBe(0.25);
    expect(share(0, 100)).toBe(0);
    expect(share(0, 0)).toBeNull();
    expect(share(5, 0)).toBeNull();
  });
});

describe("machine number order", () => {
  it("sorts by DCM number, names without a number last, ties by name", () => {
    expect(machineNumber("DCM 8")).toBe(8);
    expect(machineNumber("Prensa")).toBe(Number.POSITIVE_INFINITY);
    expect(["DCM 47", "DCM 8", "Prensa", "DCM 10"].sort(byMachineNumber)).toEqual([
      "DCM 8",
      "DCM 10",
      "DCM 47",
      "Prensa",
    ]);
    expect(["DCM 8b", "DCM 8a"].sort(byMachineNumber)).toEqual(["DCM 8a", "DCM 8b"]);
  });
});

describe("plantSummary", () => {
  it("is null when Symphony did not answer (no zeros standing in for missing data)", () => {
    expect(plantSummary(null, ["DCM1", null])).toBeNull();
  });

  it("keeps Symphony's universe and the map's apart", () => {
    const p = production(
      feed(
        [
          machine("DCM1", { ok: 10 }),
          machine("DCM2"),
          machine("DCM47", { faulted: 1 }), // reported, not drawn
          machine("DCM10"), // reported, not drawn
        ],
        { shots: [100, 200, 300], scrap: [10, 20, 30], yesterday: 9000 },
      ),
    );
    // drawn: DCM 1, DCM 2, and DCM 32 / DCM 33 that Symphony does not report
    const s = plantSummary(p, ["DCM1", "DCM2", null, null]);
    expect(s).toEqual({
      running: 2,
      symphony: 4,
      drawn: 4,
      drawnWithData: 2,
      offMap: ["DCM 10", "DCM 47"],
      shotsToday: 600,
      shotsYesterday: 9000,
      scrapToday: 60,
      scrapShare: 0.1,
    });
  });

  it("no shots today → no scrap share (not 0 %)", () => {
    const s = plantSummary(production(feed([machine("DCM1")])), ["DCM1"]);
    expect(s?.shotsToday).toBe(0);
    expect(s?.scrapShare).toBeNull();
    expect(s?.running).toBe(0);
  });

  it("an empty map and an empty feed", () => {
    const s = plantSummary(production(feed([])), []);
    expect(s).toMatchObject({ running: 0, symphony: 0, drawn: 0, drawnWithData: 0, offMap: [] });
  });

  it("lists a repeated off-map name once", () => {
    const s = plantSummary(production(feed([machine("DCM47"), machine("DCM47")])), []);
    expect(s?.offMap).toEqual(["DCM 47"]);
  });
});

describe("alertsBySerial", () => {
  it("groups by machine with its most severe alert, keeping the summary's order", () => {
    const scrap = alert({ ser: "DCM8", kind: "scrap", severity: "warning" });
    const stop = alert({ ser: "DCM8", kind: "stop", severity: "critical", minutes: 80 });
    const other = alert({ ser: "DCM9", kind: "comms", severity: "warning" });
    const m = alertsBySerial(summary([scrap, other, stop]));
    expect(m.get("DCM8")).toEqual({ severity: "critical", alerts: [scrap, stop] });
    expect(m.get("DCM9")).toEqual({ severity: "warning", alerts: [other] });
    expect(m.has("DCM1")).toBe(false);
  });

  it("a critical alert first is not downgraded by a later warning", () => {
    const m = alertsBySerial(
      summary([
        alert({ ser: "DCM8", kind: "stop", severity: "critical" }),
        alert({ ser: "DCM8", kind: "scrap", severity: "warning" }),
      ]),
    );
    expect(m.get("DCM8")?.severity).toBe("critical");
  });

  it("is empty with no alerts (and when Symphony is down)", () => {
    expect(alertsBySerial(summary([])).size).toBe(0);
    expect(
      alertsBySerial({ alerts: [], critical: 0, warning: 0, noData: 0, feedDown: true }).size,
    ).toBe(0);
  });
});

describe("mapTag", () => {
  it("stop → minutes without a shot, with its severity", () => {
    expect(mapTag([alert({ ser: "DCM37", kind: "stop", severity: "critical", minutes: 115 })])).toEqual(
      { kind: "stop", severity: "critical", text: "SIN DISP. 115 min" },
    );
  });

  it("stop with unknown minutes says so without a number", () => {
    expect(mapTag([alert({ ser: "DCM37", kind: "stop", severity: "warning" })])?.text).toBe(
      "SIN DISP.",
    );
  });

  it("lost communication", () => {
    expect(mapTag([alert({ ser: "DCM5", kind: "comms", severity: "warning", minutes: 30 })])).toEqual(
      { kind: "comms", severity: "warning", text: "SIN COM." },
    );
  });

  it("scrap alone has no tag here (it has its own SCRAP tag)", () => {
    expect(mapTag([alert({ ser: "DCM8", kind: "scrap", severity: "critical" })])).toBeNull();
    expect(mapTag([])).toBeNull();
  });

  it("picks the stop/comms alert next to a scrap one; the more severe on a tie of kinds", () => {
    expect(
      mapTag([
        alert({ ser: "DCM8", kind: "scrap", severity: "critical" }),
        alert({ ser: "DCM8", kind: "comms", severity: "warning" }),
        alert({ ser: "DCM8", kind: "stop", severity: "critical", minutes: 90 }),
      ]),
    ).toEqual({ kind: "stop", severity: "critical", text: "SIN DISP. 90 min" });
    // equal severity: the first one stays
    expect(
      mapTag([
        alert({ ser: "DCM8", kind: "comms", severity: "warning" }),
        alert({ ser: "DCM8", kind: "stop", severity: "warning", minutes: 30 }),
      ])?.kind,
    ).toBe("comms");
  });
});

describe("alertLine", () => {
  it("names the severity as the attention panel does", () => {
    expect(alertLine(alert({ ser: "X", kind: "stop", severity: "critical", title: "Sin disparar 80 min" }))).toBe(
      "Crítica: Sin disparar 80 min",
    );
    expect(alertLine(alert({ ser: "X", kind: "comms", severity: "warning", title: "Sin comunicación" }))).toBe(
      "Advertencia: Sin comunicación",
    );
  });
});
