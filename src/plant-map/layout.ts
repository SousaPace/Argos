/**
 * Plant floor plan drawn over the render in /public/plant/layout.webp. Coordinates are pixels of
 * that image (1536 × 1219); the SVG overlay uses the same viewBox, so it scales with the image.
 * If the render changes, these coordinates must be re-measured.
 */
export const PLANT_IMAGE = { src: "/plant/layout.webp", width: 1536, height: 1219 } as const;

export type Point = { x: number; y: number };

export type MachineSlot = { id: string } & Point;

/** Machines ("M" on the render), numbered left→right, top→bottom. */
export const MACHINES: MachineSlot[] = [
  // row 1 (top, split by the entrance)
  ...[280, 416, 575, 714, 856, 1118, 1255].map((x) => ({ x, y: 95 })),
  // row 2 (below offices)
  ...[430, 597, 735, 879, 1025].map((x) => ({ x, y: 390 })),
  // row 3
  ...[284, 423, 594, 734, 883, 1033, 1200].map((x) => ({ x, y: 545 })),
  // row 4 (quarantine sits between 891 and 1225)
  ...[415, 587, 734, 891, 1225].map((x) => ({ x, y: 690 })),
  // row 5
  ...[228, 395, 562, 727, 891, 1120].map((x) => ({ x, y: 865 })),
  // row 6 (bottom)
  ...[186, 376, 566, 756, 929, 1096].map((x) => ({ x, y: 1135 })),
].map((p, i) => ({ id: `M${String(i + 1).padStart(2, "0")}`, ...p }));

/**
 * Aisle centerlines, measured on the green bands of the render (2026-10-21). The render has
 * perspective, so the "vertical" aisles are slanted: segments run between measured junctions and
 * every junction is an explicit shared endpoint.
 */
const J = {
  topLeft: { x: 240, y: 157 },
  topOffice: { x: 523, y: 157 }, // top ∩ left of office block
  topEntrance: { x: 989, y: 157 },
  topRight: { x: 1320, y: 157 }, // top ∩ right of office block
  entrance: { x: 989, y: 78 },
  midLeft: { x: 320, y: 458 },
  midInner: { x: 513, y: 458 }, // middle ∩ left of office block ∩ left inner
  midRight: { x: 1357, y: 458 }, // middle ∩ right of office block ∩ right outer
  lowLeft: { x: 340, y: 775 },
  lowInner: { x: 501, y: 775 },
  lowRight: { x: 1394, y: 775 },
  botLeft: { x: 60, y: 1023 },
  botRight: { x: 1415, y: 1023 },
  rightEnd: { x: 1426, y: 1180 },
} satisfies Record<string, Point>;

/** Paths only follow these. */
export const AISLES: [Point, Point][] = [
  [J.topLeft, J.topOffice], // top
  [J.topOffice, J.topEntrance],
  [J.topEntrance, J.topRight],
  [J.entrance, J.topEntrance], // entrance
  [J.topOffice, J.midInner], // left of the office block
  [J.topRight, J.midRight], // right of the office block
  [J.midLeft, J.midInner], // middle
  [J.midInner, J.midRight],
  [J.midInner, J.lowInner], // left inner
  [J.lowLeft, J.lowInner], // lower
  [J.lowInner, J.lowRight],
  [J.midRight, J.lowRight], // right outer (bends twice with the perspective)
  [J.lowRight, J.botRight],
  [J.botRight, J.rightEnd],
  [J.botLeft, J.botRight], // bottom
];
