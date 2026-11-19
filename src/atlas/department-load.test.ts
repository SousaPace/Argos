import { describe, expect, it } from "vitest";
import { departmentLoad } from "./department-load";
import type { PartRoutes, PartRouteStep } from "./part-route";
import type { RunningMachine } from "@/symphony/production";
import type { MachineStatus } from "@/symphony/status";

const step = (code: string, department: number | null): PartRouteStep => ({
  sequence: 0,
  processCode: code,
  processName: code,
  department,
  requiresQualitySeal: false,
  stepClass: "OPERATIONAL",
});

const run = (name: string, part: string | null, lastHour: number, today: number) =>
  ({
    machine: { name, part } as MachineStatus,
    shotsLastHour: lastHour,
    shotsToday: today,
    scrapToday: 0,
  }) satisfies RunningMachine;

const routes: PartRoutes = {
  A: {
    partNumber: "A",
    description: null,
    version: 1,
    // two steps in department 120: the machine must still count once there
    steps: [step("CM", null), step("SF0", 120), step("SF1", 120), step("SH", 200)],
  },
  B: { partNumber: "B", description: null, version: 1, steps: [step("RB", 100), step("SH", 200)] },
};

describe("departmentLoad", () => {
  const { departments, withoutRoute } = departmentLoad(
    [run("DCM 1", "A", 10, 100), run("DCM 2", "B", 5, 50), run("DCM 3", "Z", 7, 70)],
    routes,
  );
  const dept = (d: number | null) => departments.find((x) => x.department === d)!;

  it("orders departments numerically, unknown department last", () => {
    expect(departments.map((d) => d.department)).toEqual([100, 120, 200, null]);
  });

  it("counts a machine once per department, even with several steps there", () => {
    expect(dept(120)).toMatchObject({ machines: ["DCM 1"], shotsLastHour: 10, shotsToday: 100 });
    expect(dept(120).processes.map((p) => p.code)).toEqual(["SF0", "SF1"]);
  });

  it("adds every machine whose route reaches the department", () => {
    expect(dept(200)).toMatchObject({
      machines: ["DCM 1", "DCM 2"],
      parts: ["A", "B"],
      shotsLastHour: 15,
      shotsToday: 150,
    });
  });

  it("lists machines whose part has no route in Atlas", () => {
    expect(withoutRoute).toEqual(["DCM 3"]);
  });
});
