// Builds public/plant/floor.webp: the concrete floor inside the plant's walls (2026-11-17, plant
// request: a bit darker than the old flat #9ca3af and with some texture, less cartoonish). Seamless
// tile: every blur wraps around the edges, so the repeated pattern shows no seams. Deterministic
// (seeded), so running it again gives the same file.
import { createRequire } from "node:module";
const sharp = createRequire(import.meta.url)("sharp");

const N = 384; // px = plan units (the map draws it 1:1)
const BASE = [0x83, 0x85, 0x88]; // neutral concrete gray, a bit darker than the old #9ca3af
let seed = 20261117;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** White noise blurred `passes` times with a wrapping box of radius r: soft, tileable blotches. */
function field(r, passes) {
  let a = Float32Array.from({ length: N * N }, () => rand() - 0.5);
  for (let p = 0; p < passes; p++)
    for (const horizontal of [true, false]) {
      const b = new Float32Array(N * N);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          let s = 0;
          for (let k = -r; k <= r; k++) {
            const xx = horizontal ? (x + k + N) % N : x;
            const yy = horizontal ? y : (y + k + N) % N;
            s += a[yy * N + xx];
          }
          b[y * N + x] = s / (2 * r + 1);
        }
      a = b;
    }
  // normalize to -1…1
  const max = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return a.map((v) => v / max);
}

const big = field(24, 2); // wide stains
const mid = field(6, 2); // trowel marks
const out = Buffer.alloc(N * N * 3);
for (let i = 0; i < N * N; i++) {
  const grain = (rand() - 0.5) * 9; // fine aggregate
  const speck = rand() < 0.004 ? -14 : 0; // a few dark specks
  const d = big[i] * 7 + mid[i] * 4 + grain + speck;
  for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(BASE[c] + d)));
}
const file = new URL("../../public/plant/floor.webp", import.meta.url).pathname;
await sharp(out, { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 92 }).toFile(file);
console.log("wrote", file);
