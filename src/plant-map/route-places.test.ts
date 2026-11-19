import { describe, expect, it } from "vitest";
import type { PartRouteStep } from "@/atlas/part-route";
import { placeKey, stepPlace, VIBRADO_KEY } from "./route-places";

const step = (processCode: string, processName: string | null = null): PartRouteStep => ({
  sequence: 1,
  processCode,
  processName,
  department: null,
  requiresQualitySeal: false,
  stepClass: "OPERATIONAL",
});
const labels = new Set(["CN125", "MC138", "LT013", "FUSIONCENTRAL", "ZINC", "DCM11"]);

describe("stepPlace", () => {
  it("die cast codes name the DCM (ERP: 42H0611 = 600 TON DC MACH #11)", () => {
    expect(stepPlace(step("42H0611"), labels)).toEqual({
      kind: "cast",
      dcm: "DCM 11",
      label: "DCM 11",
    });
    expect(stepPlace(step("42H1237"), labels)).toMatchObject({ dcm: "DCM 37" });
  });

  it("confirmed areas: central melt, zinc, finishing tables, outside, system inventory", () => {
    expect(stepPlace(step("42CM000"), labels)).toMatchObject({
      kind: "place",
      key: "FUSIONCENTRAL",
    });
    expect(stepPlace(step("42T6605"), labels)).toMatchObject({ kind: "place", key: "ZINC" });
    expect(stepPlace(step("42SF001", "SAND/FILE-DIE CAST"), labels).kind).toBe("finishing");
    expect(stepPlace(step("42OS003", "OS PAINT"), labels).kind).toBe("outside");
    expect(stepPlace(step("42OT999"), labels).kind).toBe("none");
  });

  it("SHIP (FINISH) is the arrival at the warehouse (plant, 2026-11-17)", () => {
    expect(stepPlace(step("42SH000", "SHIP (FINISH)"), labels)).toEqual({
      kind: "warehouse",
      label: "Llegada al almacén",
    });
  });

  it("machines by their code or by the name in the step; others are told missing", () => {
    expect(stepPlace(step("42CN125"), labels)).toMatchObject({ kind: "place", key: "CN125" });
    expect(stepPlace(step("42TE013", "LEAK TEST LT013"), labels)).toMatchObject({ key: "LT013" });
    expect(stepPlace(step("42CN162"), labels).kind).toBe("missing");
  });

  it("trim is on the DCM's own trim press; vibratory is the vibrado area (plant, 2026-11-18)", () => {
    expect(stepPlace(step("42TR000"), labels).kind).toBe("trim");
    expect(stepPlace(step("42TR901", "HAND BREAK"), labels).kind).toBe("trim");
    for (const c of ["42VB000", "42VB001", "42VB206"])
      expect(stepPlace(step(c, "VIBRATORY"), labels)).toMatchObject({
        kind: "place",
        key: VIBRADO_KEY,
      });
  });

  it("what the plant has not placed yet stays pending (never guessed)", () => {
    for (const c of ["42IN000", "42FL000"]) expect(stepPlace(step(c), labels).kind).toBe("pending");
    expect(stepPlace(step("42IN000", "INSPECT"), labels).label).toBe(
      "inspect: lugar por confirmar",
    );
  });

  it("rotoblast is granalla, either of the two on the plan (plant, 2026-11-18)", () => {
    for (const c of ["42RB111", "42RB115", "42RB116"])
      expect(stepPlace(step(c), labels)).toMatchObject({ kind: "place", key: "GRANALLA" });
  });

  it("an inspection is Inspección recibo only right after an outside service (2026-11-18)", () => {
    const inspect = step("42IN000", "INSPECT");
    expect(stepPlace(inspect, labels, step("42OS003", "OS PAINT")).kind).toBe("receiving");
    expect(stepPlace(inspect, labels, step("42OS017", "OS IMPREGNATE")).kind).toBe("receiving");
    expect(stepPlace(inspect, labels, step("42SF001")).kind).toBe("pending");
    expect(stepPlace(inspect, labels).kind).toBe("pending");
  });

  it("plan labels compare without spaces or case", () => {
    expect(placeKey("Fusion central\n")).toBe("FUSIONCENTRAL");
  });
});
