import { describe, expect, it } from "vitest";
import { emptyLayout, type Item, type Layout } from "@/editor/layout";
import { badgePlacement, formatEfficiency, levelColors, parseShift, tablesArea } from "./shift";

const ok = {
  version: 1,
  generatedAt: "2026-11-05T17:02:11.000Z",
  date: "2026-11-05",
  shift: "T1",
  shiftLabel: "1er turno",
  shiftRange: "07:00–15:00",
  running: true,
  total: { efficiency: 0.873, real: 412, goal: 472, level: "high" },
  mesas: [],
};

describe("eficiencia contract v1", () => {
  it("reads the shift's overall figure", () => {
    expect(parseShift(ok)).toEqual({
      date: "2026-11-05",
      shiftLabel: "1er turno",
      shiftRange: "07:00–15:00",
      running: true,
      efficiency: 0.873,
      real: 412,
      goal: 472,
      level: "high",
      mesas: [],
    });
  });

  it("reads each mesa; malformed ones are left out (2026-11-18)", () => {
    const s = parseShift({
      ...ok,
      mesas: [
        {
          id: 1,
          name: "Mesa 1",
          efficiency: 0.932,
          real: 274,
          goal: 294,
          level: "high",
          runningPart: "RB09908",
        },
        {
          id: 6,
          name: "Mesa 6",
          efficiency: null,
          real: 0,
          goal: 0,
          level: null,
          runningPart: null,
        },
        { id: 7, name: "Mesa 7", efficiency: "93" },
        null,
        // an Eficiencia without runningPart yet
        { id: 9, name: "mesa 9", efficiency: 0.94, real: 75, goal: 80, level: "high" },
      ],
    });
    expect(s?.mesas.map((m) => [m.name, m.runningPart])).toEqual([
      ["Mesa 1", "RB09908"],
      ["Mesa 6", null],
      ["mesa 9", null],
    ]);
    expect(s?.mesas[0]).toMatchObject({ efficiency: 0.932, real: 274, goal: 294, level: "high" });
  });

  it("no hour captured yet: efficiency null, shown as —", () => {
    const s = parseShift({ ...ok, total: { efficiency: null, real: 0, goal: 0, level: null } });
    expect(s).toMatchObject({ efficiency: null, level: null });
    expect(formatEfficiency(s!.efficiency)).toBe("—");
  });

  it("another version or a broken answer is not shown", () => {
    expect(parseShift({ ...ok, version: 2 })).toBeNull();
    expect(parseShift({ ...ok, total: { efficiency: "87" } })).toBeNull();
    expect(parseShift(null)).toBeNull();
    expect(parseShift("<html>")).toBeNull();
  });

  it("one decimal and the plant's colors", () => {
    expect(formatEfficiency(0.85)).toBe("85.0 %");
    expect(formatEfficiency(1.123)).toBe("112.3 %");
    expect(levelColors("low").bg).toBe("#dc2626");
    expect(levelColors("mid").bg).toBe("#facc15");
    expect(levelColors(null).bg).toBe("#e5e7eb");
  });
});

describe("tablesArea", () => {
  const table = (id: string, x: number, y: number, label = ""): Item => ({
    id,
    piece: "m-mesa-piezas",
    x,
    y,
    w: 43,
    h: 90,
    rot: 0,
    label,
  });

  it("the biggest row of tables next to each other", () => {
    const layout: Layout = {
      ...emptyLayout(),
      items: [
        table("1", 0, 0),
        table("2", 50, 0),
        table("3", 100, 0, "MESA 3"),
        table("far", 900, 900), // a table elsewhere
        { ...table("m", 150, 0), piece: "maquina" },
      ],
    };
    expect(tablesArea(layout)).toEqual({ x0: 0, y0: 0, x1: 143, y1: 90 });
  });

  it("no tables on the plan", () => {
    expect(tablesArea(emptyLayout())).toBeNull();
  });
});

describe("badgePlacement", () => {
  const item = (id: string, piece: string, x: number, y: number, w: number, h: number): Item => ({
    id,
    piece,
    x,
    y,
    w,
    h,
    rot: 0,
    label: "",
  });
  const area = { x0: 100, y0: 200, x1: 400, y1: 300 };
  it("above the tables when free; below when a machine is above", () => {
    const empty = { ...emptyLayout(), items: [item("t", "m-mesa-piezas", 250, 250, 300, 100)] };
    expect(badgePlacement(empty, area).y1).toBeLessThanOrEqual(200);
    const busy = { ...empty, items: [...empty.items, item("m", "m-dcm", 250, 160, 300, 60)] };
    expect(badgePlacement(busy, area).y0).toBeGreaterThanOrEqual(300);
  });
});
