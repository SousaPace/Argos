import { describe, expect, it } from "vitest";
import { aislePath, snapToAisle } from "./aisle-path";
import { AISLES, MACHINES, PLANT_IMAGE } from "./layout";
import { FUSION_DOCK, SPOTS, WALKWAYS, ZONES } from "./walkways";
import { MACHINE_NAMES } from "./machine-names";
import { modeLabel, statusStyle } from "../symphony/status";

describe("plant layout", () => {
  it("aisles have length (no degenerate segment)", () => {
    for (const [a, b] of AISLES) expect(a.x !== b.x || a.y !== b.y).toBe(true);
  });

  it("everything sits inside the image and machine ids are unique", () => {
    for (const p of [...MACHINES, ...AISLES.flat()]) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(PLANT_IMAGE.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(PLANT_IMAGE.height);
    }
    expect(new Set(MACHINES.map((m) => m.id)).size).toBe(MACHINES.length);
  });
});

describe("aislePath", () => {
  const box: [{ x: number; y: number }, { x: number; y: number }][] = [
    [{ x: 0, y: 0 }, { x: 100, y: 0 }],
    [{ x: 100, y: 0 }, { x: 100, y: 100 }],
    [{ x: 0, y: 100 }, { x: 100, y: 100 }],
  ];

  it("snaps a point to the nearest aisle", () => {
    expect(snapToAisle({ x: 30, y: 10 }, box)).toEqual({ x: 30, y: 0 });
  });

  it("walks along the aisles, turning at the corners", () => {
    const path = aislePath({ x: 20, y: 10 }, { x: 20, y: 90 }, box);
    expect(path).toEqual([
      { x: 20, y: 10 },
      { x: 20, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 20, y: 100 },
      { x: 20, y: 90 },
    ]);
  });

  it("connects every pair of machines on the real plan (no isolated aisle)", () => {
    const from = MACHINES[0];
    for (const m of MACHINES) {
      const p = aislePath(from, m);
      expect(p[0]).toEqual(from);
      expect(p.at(-1)).toEqual(m);
      // Between the two entry points every leg runs along an aisle (a broken graph would fall
      // back to a straight line across machines).
      for (let i = 2; i < p.length - 1; i++) {
        const mid = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 };
        const q = snapToAisle(mid);
        expect(Math.hypot(q.x - mid.x, q.y - mid.y)).toBeLessThan(1.5);
      }
    }
  });
});

describe("people walkways", () => {
  it("every spot is reachable along aisles and walkways from every other", () => {
    for (const from of SPOTS)
      for (const to of SPOTS) {
        if (from === to) continue;
        const p = aislePath(from, to, WALKWAYS);
        for (let i = 2; i < p.length - 1; i++) {
          const mid = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 };
          const q = snapToAisle(mid, WALKWAYS);
          expect(Math.hypot(q.x - mid.x, q.y - mid.y)).toBeLessThan(1.5);
        }
      }
  });

  it("forklift routes ignore the walkways (aisles only)", () => {
    const p = aislePath(MACHINES[14], MACHINES[16]); // two machines in row 3
    for (let i = 2; i < p.length - 1; i++) {
      const mid = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 };
      const q = snapToAisle(mid, AISLES);
      expect(Math.hypot(q.x - mid.x, q.y - mid.y)).toBeLessThan(1.5);
    }
  });
});

describe("forklift trips", () => {
  it("fusion and every machine and storage zone are reachable along the aisles", () => {
    const stops = [FUSION_DOCK, ...MACHINES, ...ZONES];
    for (const a of stops)
      for (const b of stops) {
        if (a === b) continue;
        const p = aislePath(snapToAisle(a), b).slice(0, -1);
        for (let i = 1; i < p.length; i++) {
          const mid = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 };
          const q = snapToAisle(mid, AISLES);
          expect(Math.hypot(q.x - mid.x, q.y - mid.y)).toBeLessThan(1.5);
        }
      }
  });
});

describe("machine names and status", () => {
  it("names point at existing slots and are unique", () => {
    const ids = new Set(MACHINES.map((m) => m.id));
    for (const slot of Object.keys(MACHINE_NAMES)) expect(ids.has(slot)).toBe(true);
    const sers = Object.values(MACHINE_NAMES).flatMap((n) => (n.ser ? [n.ser] : []));
    expect(new Set(sers).size).toBe(sers.length);
  });

  it("rows are named as the plant gave them, left to right", () => {
    const row = (i: number) => {
      const ys = [...new Set(MACHINES.map((m) => m.y))];
      return MACHINES.filter((m) => m.y === ys[i]).map((m) => MACHINE_NAMES[m.id]?.name ?? "-");
    };
    expect(row(0)).toEqual(["DCM 43", "DCM 38", "DCM 37", "DCM 41", "DCM 8", "DCM 9", "DCM 39"]);
    expect(row(1)).toEqual(["DCM 28", "DCM 27", "DCM 14", "DCM 42", "DCM 16"]);
    expect(row(2)).toEqual(["DCM 17", "DCM 18", "DCM 19", "DCM 20", "DCM 21", "DCM 12", "DCM 22"]);
    expect(row(3)).toEqual(["DCM 23", "DCM 3", "DCM 4", "DCM 25", "DCM 1"]);
    expect(row(4)).toEqual(["DCM 54", "DCM 48", "DCM 32", "DCM 33", "DCM 35", "DCM 36"]);
    expect(row(5)).toEqual(["DCM 50", "DCM 53", "DCM 49", "DCM 46", "DCM 11", "DCM 51"]);
    // every slot is named, and no name is used twice
    const names = Object.values(MACHINE_NAMES).map((n) => n.name);
    expect(names.length).toBe(MACHINES.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it("uses the DCM screen's colors and labels", () => {
    expect(statusStyle(0)).toMatchObject({ label: "Offline", color: "#334155" });
    expect(statusStyle(1)).toMatchObject({ label: "OK", color: "#2563EB" });
    expect(statusStyle(2)).toMatchObject({ label: "Process", color: "#EAB308" });
    expect(statusStyle(3)).toMatchObject({ label: "Fault", color: "#DC2626" });
    expect(statusStyle(4)).toMatchObject({ label: "Down", color: "#EA580C" });
    expect(statusStyle(6)).toMatchObject({ label: "Die setup", color: "#9333EA" });
    expect(statusStyle(9).label).toBe("Estado 9"); // unknown code: shown raw, not guessed
    expect([0, 1, 2, 3].map(modeLabel)).toEqual(["PO", "M", "SA", "A"]);
  });
});
