/**
 * Plant floor plan drawn over the render in /public/plant/layout.webp. Coordinates are pixels of
 * that image (1413 × 1113); the SVG overlay uses the same viewBox, so it scales with the image.
 * The render is a straight top view (no perspective). If it changes, re-measure these.
 */
export const PLANT_IMAGE = { src: "/plant/layout.webp", width: 1413, height: 1113 } as const;

export type Point = { x: number; y: number };

export type MachineSlot = { id: string } & Point;

/**
 * Machines ("M" on the render), numbered left→right, top→bottom. Center of each machine's
 * yellow outline, detected from the render's machine bodies (2026-10-21).
 */
export const MACHINES: MachineSlot[] = [
  // row 1 (top, split by the entrance)
  ...[234, 370, 517, 650, 777, 1040, 1166].map((x) => ({ x, y: 95 })),
  // row 2 (below offices)
  ...[368, 534, 666, 801, 934].map((x) => ({ x, y: 398 })),
  // row 3
  ...[258, 380, 534, 665, 801, 936, 1085].map((x) => ({ x, y: 554 })),
  // row 4 (quarantine sits between 800 and 1104)
  ...[378, 534, 666, 800, 1104].map((x) => ({ x, y: 689 })),
  // row 5
  ...[219, 361, 525, 664, 803, 952].map((x) => ({ x, y: 851 })),
  // row 6 (bottom)
  ...[192, 345, 495, 646, 800, 951].map((x) => ({ x, y: 1043 })),
].map((p, i) => ({ id: `M${String(i + 1).padStart(2, "0")}`, ...p }));

/**
 * Aisle centerlines, measured on the green bands of the render (2026-10-21). All straight except
 * the right outer aisle, which leans ~13 px top to bottom: it runs through measured junctions.
 * Every junction is an explicit shared endpoint.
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
  rightEnd: { x: 1260, y: 1070 },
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
  [J.botRight, J.rightEnd],
  [J.midLeft, J.midInner], // middle
  [J.midInner, J.midRight],
  [J.lowLeft, J.lowInner], // lower
  [J.lowInner, J.lowRight],
  [J.botLeft, J.botInner], // bottom
  [J.botInner, J.botRight],
];
