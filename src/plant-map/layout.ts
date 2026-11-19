/**
 * Plant floor plan drawn over the render in /public/plant/layout.webp. Coordinates are pixels of
 * that image (1414 × 1113); the SVG overlay uses the same viewBox, so it scales with the image.
 * The render is a straight top view (no perspective). If it changes, re-measure these.
 */
export const PLANT_IMAGE = { src: "/plant/layout.webp", width: 1414, height: 1113 } as const;

export type Point = { x: number; y: number };

export type MachineSlot = { id: string } & Point;

/**
 * Machines ("M" on the render), numbered left→right, top→bottom. Center of each machine's
 * yellow outline, detected from the render's machine bodies (body centroid + (25, 17), the offset
 * calibrated on the previous render; re-detected for the 2026-10-29 render, whose bottom row sits
 * further left).
 */
export const MACHINES: MachineSlot[] = [
  // row 1 (top, split by the entrance)
  ...[235, 372, 517, 651, 778, 1042, 1168].map((x) => ({ x, y: 95 })),
  // row 2 (below offices)
  ...[370, 536, 669, 804, 936].map((x) => ({ x, y: 397 })),
  // row 3
  ...[259, 384, 537, 669, 803, 938, 1087].map((x) => ({ x, y: 553 })),
  // row 4 (quarantine sits between 801 and 1106)
  ...[380, 536, 668, 801, 1106].map((x) => ({ x, y: 688 })),
  // row 5
  ...[223, 363, 526, 666, 807, 955].map((x) => ({ x, y: 850 })),
  // row 6 (bottom)
  ...[108, 248, 390, 527, 669, 805].map((x) => ({ x, y: 1042 })),
].map((p, i) => ({ id: `M${String(i + 1).padStart(2, "0")}`, ...p }));

/**
 * Aisle centerlines, measured on the green bands of the render (2026-10-21, re-checked on the
 * 2026-10-29 render: same bands within 2 px). All straight except the right outer aisle, which
 * leans ~13 px top to bottom: it runs through measured junctions. Every junction is an explicit
 * shared endpoint. Since 2026-10-29 the right outer aisle ends at the bottom aisle. The new
 * render's inner vertical aisle stopped at y≈904; it was extended in the image down to the bottom
 * aisle (a copy of the same aisle above), so it meets it again.
 */
const J = {
  topLeft: { x: 157, y: 164 },
  topInner: { x: 452, y: 164 },
  topEntrance: { x: 916, y: 164 },
  topRight: { x: 1245, y: 164 },
  entrance: { x: 916, y: 40 },
  midLeft: { x: 271, y: 470 },
  midInner: { x: 452, y: 470 },
  midRight: { x: 1250, y: 470 },
  lowLeft: { x: 297, y: 763 },
  lowInner: { x: 452, y: 763 },
  lowRight: { x: 1255, y: 763 },
  botLeft: { x: 80, y: 967 },
  botInner: { x: 452, y: 967 },
  botRight: { x: 1258, y: 967 },
} satisfies Record<string, Point>;

/** Paths only follow these. */
export const AISLES: [Point, Point][] = [
  [J.topLeft, J.topInner], // top
  [J.topInner, J.topEntrance],
  [J.topEntrance, J.topRight],
  [J.entrance, J.topEntrance], // entrance
  [J.topInner, J.midInner], // inner vertical
  [J.midInner, J.lowInner],
  [J.lowInner, J.botInner],
  [J.topRight, J.midRight], // right outer
  [J.midRight, J.lowRight],
  [J.lowRight, J.botRight],
  [J.midLeft, J.midInner], // middle
  [J.midInner, J.midRight],
  [J.lowLeft, J.lowInner], // lower
  [J.lowInner, J.lowRight],
  [J.botLeft, J.botInner], // bottom
  [J.botInner, J.botRight],
];
