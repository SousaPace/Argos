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

/** Aisle centerlines (green on the render) as straight segments. Paths only follow these. */
export const AISLES: [Point, Point][] = [
  [{ x: 232, y: 157 }, { x: 1345, y: 157 }], // top
  [{ x: 988, y: 60 }, { x: 988, y: 157 }], // entrance
  [{ x: 518, y: 157 }, { x: 518, y: 460 }], // left of the office block
  [{ x: 1345, y: 157 }, { x: 1345, y: 460 }], // right of the office block
  [{ x: 300, y: 460 }, { x: 1415, y: 460 }], // middle
  [{ x: 1345, y: 392 }, { x: 1415, y: 392 }], // to the exit
  [{ x: 505, y: 460 }, { x: 505, y: 775 }], // left inner
  [{ x: 210, y: 775 }, { x: 1415, y: 775 }], // lower
  [{ x: 1415, y: 392 }, { x: 1415, y: 1180 }], // right outer
  [{ x: 55, y: 1022 }, { x: 1415, y: 1022 }], // bottom
];
