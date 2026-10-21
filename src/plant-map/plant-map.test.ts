import { describe, expect, it } from "vitest";
import { aislePath, snapToAisle } from "./aisle-path";
import { AISLES, MACHINES, PLANT_IMAGE } from "./layout";
import { provisionalMachines } from "./placement";
import { buildReplayJobs } from "./replay";
import { FUSION_DOCK, SPOTS, WALKWAYS } from "./walkways";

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

describe("provisionalMachines (phase 1)", () => {
  it("gives each process one machine, deterministic and in numeric code order", () => {
    const m = provisionalMachines(["900", "100", "300A", "100", "200"]);
    expect([...m.keys()]).toEqual(["100", "200", "300A", "900"]);
    expect(new Set([...m.values()].map((s) => s.id)).size).toBe(4);
    expect(provisionalMachines(["200", "900", "300A", "100"])).toEqual(m);
  });

  it("wraps around when there are more processes than machines", () => {
    const codes = Array.from({ length: MACHINES.length + 2 }, (_, i) => `P${i}`);
    const m = provisionalMachines(codes);
    expect(m.size).toBe(codes.length);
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

describe("forklift route replay", () => {
  const routes = [
    { display: "LOAD-000017", processCodes: ["100", "200", "200", "325D", "X99", "900"] },
    { display: "LOAD-000016", processCodes: ["100", "900"] },
  ];
  const placement = provisionalMachines(["100", "200", "325D", "900"]);
  const jobs = buildReplayJobs(routes, (c) => placement.get(c) ?? null);

  it("goes fusion → route machines in order → storage, merging repeats and skipping unknowns", () => {
    expect(jobs[0].load).toBe("LOAD-000017");
    expect(jobs[0].stops.map((s) => s.label)).toEqual(["Fusión", "100", "200", "325D", "900", "Almacén"]);
    expect(jobs[0].stops[0]).toMatchObject({ kind: "FUSION", at: FUSION_DOCK });
    expect(jobs[0].stops.at(-1)?.kind).toBe("STORAGE");
  });

  it("alternates the storage zone between jobs", () => {
    expect(jobs[0].stops.at(-1)?.zone).not.toBe(jobs[1].stops.at(-1)?.zone);
  });

  it("every leg of a job runs along the aisles", () => {
    for (const job of jobs)
      for (let k = 1; k < job.stops.length; k++) {
        const p = aislePath(snapToAisle(job.stops[k - 1].at), job.stops[k].at).slice(0, -1);
        for (let i = 1; i < p.length; i++) {
          const mid = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 };
          const q = snapToAisle(mid, AISLES);
          expect(Math.hypot(q.x - mid.x, q.y - mid.y)).toBeLessThan(1.5);
        }
      }
  });
});
