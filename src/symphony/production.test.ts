import { describe, expect, it } from "vitest";
import { pastHourShots, production, sinceMidnight } from "./production";
import type { MachineFeed, MachineStatus } from "./status";

const zeros = (n: number) => new Array<number>(n).fill(0);

function machine(
  over: Partial<Omit<MachineStatus, "detail">> & { detail?: Partial<MachineStatus["detail"]> },
) {
  const { detail, ...rest } = over;
  return {
    ser: "X",
    name: "DCM X",
    status: 1,
    mode: 0,
    cycleTime: 0,
    perf: 0,
    lastShot: null,
    part: null,
    partName: null,
    ...rest,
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
      dailyShots: zeros(10),
      dailyScrap: zeros(10),
      ...detail,
    },
  } satisfies MachineStatus;
}

function feed(machines: MachineStatus[], hour: number, plantHourly = zeros(24)): MachineFeed {
  return {
    hour,
    machines,
    plant: {
      hourlyShots: plantHourly,
      hourlyScrap: zeros(24),
      dailyShots: [0, 19546, ...zeros(8)],
      dailyScrap: zeros(10),
      avgPerformance: 0,
      avgQuality: 0,
      avgOee: 0,
    },
  };
}

describe("production figures", () => {
  it("counts past-hour shots like the detail panel (ok + out of process + faulted)", () => {
    expect(pastHourShots(machine({ detail: { ok: 82, outOfProcess: 7, faulted: 1 } }))).toBe(90);
  });

  it("today = from 00:00, i.e. indexes `hour` down to 0", () => {
    const hourly = Array.from({ length: 24 }, (_, i) => i + 1); // value = hours ago + 1
    expect(sinceMidnight(hourly, 0)).toBe(1);
    expect(sinceMidnight(hourly, 9)).toBe(55); // 1 + … + 10
  });

  it("running machines, and the distinct dies and parts they run", () => {
    const p = production(
      feed(
        [
          machine({ part: "C1", detail: { dieId: "2204-113-00", ok: 10 } }),
          machine({ part: "C1", detail: { dieId: "2204-112-01", outOfProcess: 5 } }),
          machine({ part: "C2", detail: { dieId: "2200-099-00" } }), // die mounted, no shots
        ],
        9,
      ),
    );
    expect(p.running).toHaveLength(2);
    expect(p.dies).toEqual(["2204-112-01", "2204-113-00"]);
    expect(p.parts).toEqual(["C1"]);
  });

  it("averages performance over running machines only", () => {
    const p = production(
      feed(
        [
          machine({ perf: 1.0, detail: { ok: 1 } }),
          machine({ perf: 0.5, detail: { ok: 1 } }),
          machine({ perf: 0 }),
        ],
        9,
      ),
    );
    expect(p.runningAvgPerformance).toBe(75);
  });
});
