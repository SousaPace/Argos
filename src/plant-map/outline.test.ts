import { describe, expect, it } from "vitest";
import { emptyLayout, type Layout } from "@/editor/layout";
import { dockFloor, plantOutline } from "./outline";

const wall = (id: string, pts: [number, number][]) => ({
  id,
  kind: "wall" as const,
  points: pts.map(([x, y]) => ({ x, y })),
});

// the official layout of 2026-11-09: one long wall, door gaps on the right, three inner walls
const layout: Layout = {
  ...emptyLayout(),
  paths: [
    wall("inner1", [
      [1445, 1610],
      [1150, 1610],
    ]),
    wall("inner2", [
      [2320, 1500],
      [2320, 1935],
    ]),
    wall("inner3", [
      [2395, 2500],
      [2660, 2500],
    ]),
    wall("main", [
      [1960, 490],
      [1105, 490],
      [1105, 1590],
      [880, 1590],
      [880, 3620],
      [3010, 3620],
      [3010, 2450],
      [2710, 2450],
      [2710, 1880],
      [2430, 1880],
    ]),
    wall("r1", [
      [2435, 1510],
      [2525, 1510],
    ]),
    wall("r2", [
      [2530, 1400],
      [2440, 1400],
      [2440, 955],
      [2530, 955],
    ]),
    wall("r3", [
      [2075, 490],
      [2440, 490],
      [2440, 845],
      [2515, 845],
    ]),
  ],
};

describe("plantOutline", () => {
  it("joins the outer wall pieces across the doors and leaves the inner walls out", () => {
    const ring = plantOutline(layout)!;
    expect(ring.map((p) => `${p.x},${p.y}`)).toEqual([
      "1960,490",
      "1105,490",
      "1105,1590",
      "880,1590",
      "880,3620",
      "3010,3620",
      "3010,2450",
      "2710,2450",
      "2710,1880",
      "2430,1880",
      "2435,1510",
      "2525,1510",
      "2530,1400",
      "2440,1400",
      "2440,955",
      "2530,955",
      "2515,845",
      "2440,845",
      "2440,490",
      "2075,490",
    ]);
  });
  it("joins a corner drawn a bit off (ends close but not lined up)", () => {
    const ring = plantOutline({
      ...emptyLayout(),
      paths: [
        wall("a", [
          [0, 0],
          [1000, 0],
          [1000, 1000],
          [400, 1000],
        ]),
        // starts 80 left and 45 below where "a" ends
        wall("b", [
          [320, 1045],
          [0, 1045],
          [0, 0],
        ]),
      ],
    });
    // the last wall (horizontal, y 1000) runs on to x 320, then down to the next one: no diagonal
    expect(ring?.slice(3, 6)).toEqual([
      { x: 400, y: 1000 },
      { x: 320, y: 1000 },
      { x: 320, y: 1045 },
    ]);
  });
  it("no ring without walls that close", () => {
    expect(
      plantOutline({
        ...emptyLayout(),
        paths: [
          wall("a", [
            [0, 0],
            [100, 0],
          ]),
        ],
      }),
    ).toBeNull();
    expect(plantOutline(emptyLayout())).toBeNull();
  });
});

describe("dockFloor", () => {
  it("covers the trucks out to the walls right next to them, adding no wall", () => {
    const trucks = [
      { x0: 2400, y0: 1535, x1: 2650, y1: 1606 },
      { x0: 2400, y0: 1795, x1: 2650, y1: 1866 },
    ];
    const walls = [
      [
        { x: 2320, y: 1500 },
        { x: 2320, y: 1935 },
      ],
      [
        { x: 2405, y: 1510 },
        { x: 2525, y: 1510 },
      ],
      [
        { x: 2730, y: 1890 },
        { x: 2400, y: 1890 },
      ],
    ];
    // up to where the left wall ends (1500), not only to the wall above (1510): no sliver
    expect(dockFloor(trucks, walls)).toEqual({ x0: 2320, y0: 1500, x1: 2650, y1: 1890 });
    expect(dockFloor([], walls)).toBeNull();
  });
});
