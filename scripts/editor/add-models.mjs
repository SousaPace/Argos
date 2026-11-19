// Adds (or replaces) renders in the editor palette without rebuilding the rest (build-pieces.mjs
// needs source files that are gone). These renders paint their background (dark grid, yellow line)
// instead of leaving it transparent, and it is too close to the machines' dark parts to key out by
// colour: `keep` lists the rectangles (source pixels) that make up the machine; the rest is cleared
// (null = the whole image). Renders on a plain black background also pass `dark`: black (all
// channels below it) reached from the border is cleared too.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const sharp = createRequire(import.meta.url)("sharp");
const D = "/mnt/c/Users/q6ujxs1/Downloads/";
const out = new URL("../../public/editor/pieces/", import.meta.url).pathname;

// [id, label, kind, file, keep rects [x0, y0, x1, y1] | null, width on the plan, dark?]
const ADDED = [
  [
    "m-torno",
    "Torno CNC",
    "machine",
    D + "tenko.png",
    [
      [290, 193, 458, 675],
      [275, 335, 458, 670],
      [455, 162, 685, 670],
      [685, 178, 1365, 670],
      [1365, 166, 1480, 670],
      [1478, 250, 1488, 670],
      [300, 670, 1460, 746],
    ],
    140,
  ],
  [
    "m-okuma",
    "Centro de maquinado Okuma",
    "machine",
    D + "42ebc435-d3fc-4c65-8d78-c1ea3fb166c2.png",
    [
      [118, 190, 445, 690],
      [215, 152, 432, 190],
      [432, 195, 1248, 690],
      [495, 640, 612, 766],
      [500, 158, 566, 200],
      [598, 62, 702, 240],
      [697, 145, 752, 240],
      [752, 100, 910, 240],
      [955, 112, 1100, 240],
      [1118, 102, 1220, 240],
      // the black cabinet on the right (x ≥ 1250) is left out on purpose: cut at the user's request
      [962, 670, 1012, 762],
    ],
    122, // same scale as before the cut (180 for the full 1668 px)
  ],
  [
    "m-maquina-azul",
    "Máquina (vista superior, azul)",
    "machine",
    D + "5ba1e720-464d-4d81-862d-ea4179ee7093.png",
    [
      [197, 388, 1058, 1060],
      [240, 1060, 1015, 1113],
      [205, 165, 490, 390],
      [170, 262, 215, 312],
      [490, 130, 722, 422],
      [720, 138, 950, 292],
      [720, 290, 822, 422],
      [820, 160, 1062, 390],
      [1050, 390, 1062, 560],
      [935, 558, 1084, 737],
    ],
    100,
  ],
  [
    "m-taladro",
    "Taladro de columna",
    "machine",
    D + "c2d95d24-4f1a-445c-b180-07384a6672fd.png",
    // the render glows (blue / yellow / white) around the machine: keep only its outline
    [
      [400, 10, 634, 345],
      [318, 130, 432, 405],
      [236, 396, 334, 734],
      [318, 330, 662, 962],
      [320, 643, 420, 950],
      [342, 868, 670, 1132],
      [316, 1118, 702, 1508],
    ],
    36,
    28,
  ],
  [
    "m-estacion-fixture",
    "Estación neumática con fixture",
    "machine",
    D + "302a632d-6e40-4766-bfb3-82f071d13e73.png",
    null,
    90,
    24,
  ],
];

const manifest = JSON.parse(readFileSync(out + "manifest.json", "utf8"));
for (const [id, label, kind, file, keep, width, dark] of ADDED) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const inside = (x, y) =>
    !keep || keep.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (!inside(x, y)) data[(y * W + x) * 4 + 3] = 0;
  if (dark) {
    // flood from the border through black (or already cleared) pixels
    const isBg = (i) =>
      data[i * 4 + 3] === 0 || Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) < dark;
    const seen = new Uint8Array(W * H);
    const queue = [];
    for (let x = 0; x < W; x++) queue.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) queue.push(y * W, y * W + W - 1);
    while (queue.length) {
      const i = queue.pop();
      if (seen[i] || !isBg(i)) continue;
      seen[i] = 1;
      data[i * 4 + 3] = 0;
      const x = i % W;
      if (x > 0) queue.push(i - 1);
      if (x < W - 1) queue.push(i + 1);
      if (i >= W) queue.push(i - W);
      if (i < (H - 1) * W) queue.push(i + W);
    }
  }
  const trimmed = await sharp(data, { raw: { width: W, height: info.height, channels: 4 } })
    .trim()
    .png()
    .toBuffer();
  const meta = await sharp(trimmed).metadata();
  await sharp(trimmed)
    .resize({ width: Math.min(900, meta.width) })
    .webp({ quality: 85 })
    .toFile(out + id + ".webp");
  const piece = {
    id,
    label,
    kind,
    src: "/editor/pieces/" + id + ".webp",
    w: width,
    h: Math.round((width * meta.height) / meta.width),
    origin: null,
  };
  const at = manifest.findIndex((p) => p.id === id);
  if (at >= 0) manifest[at] = piece;
  else manifest.push(piece);
}
writeFileSync(out + "manifest.json", JSON.stringify(manifest, null, 1));
console.log(ADDED.length, "added,", manifest.length, "pieces");
