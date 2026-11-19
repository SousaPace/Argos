import { describe, expect, it } from "vitest";
import type { MachineFeed, MachineStatus } from "@/symphony/status";
import { byImportance, operationalAlerts, wilsonLower, type Alert } from "./alerts";

const zeros = (n: number) => new Array<number>(n).fill(0);
const NOW = Date.parse("2026-10-30T16:30:00-06:00");
// 16:xx → shift 15–23: index 0 = 16:00, 1 = 15:00 (current shift); 2… = earlier hours
const HOUR = 16;
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function machine(over: {
  ser: string;
  status?: number;
  lastShot?: string | null;
  shots?: number[];
  scrap?: number[];
  std?: number;
}): MachineStatus {
  const fill = (v: number[] = []) => [...v, ...zeros(24 - v.length)];
  return {
    ser: over.ser,
    name: over.ser.replace("DCM", "DCM "),
    status: over.status ?? 1,
    mode: 2,
    cycleTime: 30,
    perf: 1,
    lastShot: over.lastShot === undefined ? minutesAgo(1) : over.lastShot,
    part: null,
    partName: null,
    detail: {
      make: null,
      model: null,
      shotCount: 0,
      dieId: null,
      customer: null,
      avgCycleTime: 30,
      standardPerHour: over.std ?? 0,
      quality: 0,
      oee: 0,
      ok: 0,
      outOfProcess: 0,
      faulted: 0,
      hourlyShots: fill(over.shots),
      hourlyScrap: fill(over.scrap),
      hourlyStartup: zeros(24),
      dailyShots: zeros(10),
      dailyScrap: zeros(10),
    },
  };
}
const feed = (...machines: MachineStatus[]): MachineFeed => ({
  hour: HOUR,
  machines,
  plant: {
    hourlyShots: zeros(24),
    hourlyScrap: zeros(24),
    hourlyStartup: zeros(24),
    dailyShots: zeros(10),
    dailyScrap: zeros(10),
    dailyStartup: zeros(10),
    avgPerformance: 0,
    avgQuality: 0,
    avgOee: 0,
  },
});
const find = (alerts: Alert[], key: string) => alerts.find((a) => a.key === key);

describe("scrap alerts", () => {
  it("weighs volume: 35 % of 1,000 shots outranks 100 % of 2 (which does not even alert)", () => {
    const { alerts } = operationalAlerts(
      feed(
        machine({ ser: "DCM1", shots: [500, 500], scrap: [175, 175] }),
        machine({ ser: "DCM2", shots: [2], scrap: [2] }),
      ),
      NOW,
    );
    expect(find(alerts, "scrap:DCM1")).toBeDefined();
    expect(find(alerts, "scrap:DCM2")).toBeUndefined(); // under 20 shots: no evidence
  });

  it("is critical only when clearly above the machine's own normal", () => {
    const base = Array.from({ length: 22 }, () => 100); // earlier hours: 100 shots each
    const { alerts } = operationalAlerts(
      feed(
        // normal ~10 %, now 40 % of 400 → abnormal
        machine({
          ser: "DCM1",
          shots: [200, 200, ...base],
          scrap: [80, 80, ...base.map(() => 10)],
        }),
        // always ~45 %, now 45 % → chronic, warning only
        machine({
          ser: "DCM2",
          shots: [200, 200, ...base],
          scrap: [90, 90, ...base.map(() => 45)],
        }),
      ),
      NOW,
    );
    expect(find(alerts, "scrap:DCM1")?.severity).toBe("critical");
    expect(find(alerts, "scrap:DCM2")?.severity).toBe("warning");
  });

  it("Wilson lower bound grows with volume", () => {
    expect(wilsonLower(7, 20)).toBeLessThan(wilsonLower(350, 1000));
  });
});

describe("stop alerts (time without a shot)", () => {
  const producing = { shots: [0, 120, 120] }; // shot in the last 3 hours

  it("warns past 22 min and is critical past 71 min (Stoppage Report p90 / p99)", () => {
    const { alerts } = operationalAlerts(
      feed(
        machine({ ser: "DCM1", ...producing, lastShot: minutesAgo(10) }),
        machine({ ser: "DCM2", ...producing, lastShot: minutesAgo(30) }),
        machine({ ser: "DCM3", ...producing, lastShot: minutesAgo(90) }),
      ),
      NOW,
    );
    expect(find(alerts, "stop:DCM1")).toBeUndefined();
    expect(find(alerts, "stop:DCM2")?.severity).toBe("warning");
    expect(find(alerts, "stop:DCM3")?.severity).toBe("critical");
  });

  it("does not alert a machine that was not producing (idle, not scheduled)", () => {
    const { alerts } = operationalAlerts(
      feed(machine({ ser: "DCM1", shots: [], lastShot: minutesAgo(600) })),
      NOW,
    );
    expect(alerts).toEqual([]);
  });

  it("estimates the shots not made from the standard", () => {
    const { alerts } = operationalAlerts(
      feed(machine({ ser: "DCM1", ...producing, lastShot: minutesAgo(30), std: 120 })),
      NOW,
    );
    expect(find(alerts, "stop:DCM1")?.impact).toBe(60);
  });
});

describe("communication", () => {
  it("an Offline machine that was producing is 'sin datos', never a stop", () => {
    const s = operationalAlerts(
      feed(machine({ ser: "DCM1", status: 0, shots: [0, 100], lastShot: minutesAgo(40) })),
      NOW,
    );
    expect(s.noData).toBe(1);
    expect(find(s.alerts, "comms:DCM1")).toBeDefined();
    expect(find(s.alerts, "stop:DCM1")).toBeUndefined();
  });

  it("an Offline machine idle for days is not counted", () => {
    const s = operationalAlerts(feed(machine({ ser: "DCM1", status: 0, lastShot: null })), NOW);
    expect(s.noData).toBe(0);
    expect(s.alerts).toEqual([]);
  });

  it("Symphony not answering is reported as such, with no invented alerts", () => {
    expect(operationalAlerts(null, NOW)).toMatchObject({ feedDown: true, alerts: [] });
  });
});

describe("lifecycle and order", () => {
  it("one anomaly is one alert, with a stable key across refreshes", () => {
    const m = machine({ ser: "DCM1", shots: [0, 120, 120], lastShot: minutesAgo(30) });
    const first = operationalAlerts(feed(m, m), NOW).alerts.map((a) => a.key);
    const later = operationalAlerts(feed(m), NOW + 60_000).alerts.map((a) => a.key);
    expect(first).toEqual(["stop:DCM1"]); // duplicated feed entry → still one alert
    expect(later).toEqual(first);
  });

  it("disappears when the condition clears", () => {
    const stopped = machine({ ser: "DCM1", shots: [0, 120], lastShot: minutesAgo(30) });
    const back = machine({ ser: "DCM1", shots: [10, 120], lastShot: minutesAgo(1) });
    expect(operationalAlerts(feed(stopped), NOW).alerts).toHaveLength(1);
    expect(operationalAlerts(feed(back), NOW).alerts).toHaveLength(0);
  });

  it("orders by severity, then shots affected, then duration", () => {
    const a = (severity: Alert["severity"], impact: number, minutes: number | null): Alert => ({
      key: `${severity}${impact}${minutes}`,
      kind: "stop",
      severity,
      ser: "x",
      name: "x",
      title: "",
      detail: "",
      impact,
      minutes,
    });
    const sorted = [
      a("warning", 900, 50),
      a("critical", 10, 80),
      a("critical", 300, 30),
      a("critical", 300, 90),
    ].sort(byImportance);
    expect(sorted.map((x) => x.key)).toEqual([
      "critical30090",
      "critical30030",
      "critical1080",
      "warning90050",
    ]);
  });
});
