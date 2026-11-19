import { describe, expect, it } from "vitest";
import { aislePath } from "./aisle-path";
import type { Point } from "./layout";

type Segment = [Point, Point];
const P = (x: number, y: number): Point => ({ x, y });

// A short straight lane (y = 0) and a longer detour over the green walkway (y = 100).
const lane: Segment = [P(0, 0), P(400, 0)];
const greenUp: Segment = [P(0, 0), P(0, 100)];
const green: Segment = [P(0, 100), P(400, 100)];
const greenDown: Segment = [P(400, 100), P(400, 0)];
const net = [lane, greenUp, green, greenDown];

describe("aislePath with a preferred (green) walkway", () => {
  it("without preference takes the shortest lane", () => {
    expect(aislePath(P(0, -10), P(400, -10), net)).toContainEqual(P(400, 0));
    expect(aislePath(P(0, -10), P(400, -10), net)).not.toContainEqual(P(0, 100));
  });

  it("keeps to the green walkway when it is not much longer", () => {
    const path = aislePath(P(0, -10), P(400, -10), net, new Set([greenUp, green, greenDown]));
    expect(path).toContainEqual(P(0, 100));
    expect(path).toContainEqual(P(400, 100));
  });

  it("steps onto the green walkway from a nearby spot, not onto a closer lane", () => {
    // 20 from the lane, 80 from the green walkway: within the slack, so it enters on the green one
    const path = aislePath(P(200, 20), P(0, 100), net, new Set([greenUp, green, greenDown]));
    expect(path[1]).toEqual(P(200, 100));
  });
});
