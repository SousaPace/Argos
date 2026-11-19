// One-off: crops every piece of scripts/editor/pieces.mjs into public/editor/pieces/ + manifest.json.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { MODELS, PIECES, R1, R2, R2_SCALE } from "./pieces.mjs";
const sharp = createRequire(import.meta.url)("sharp");
const out = new URL("../../public/editor/pieces/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const manifest = [];
for (const [id, label, kind, src, [x0, y0, x1, y1]] of PIECES) {
  const w = x1 - x0,
    h = y1 - y0;
  await sharp(src === "R1" ? R1 : R2)
    .extract({ left: x0, top: y0, width: w, height: h })
    .png()
    .toFile(out + id + ".png");
  const k = src === "R1" ? 1 : R2_SCALE;
  manifest.push({
    id,
    label,
    kind,
    src: "/editor/pieces/" + id + ".png",
    w: Math.round(w * k),
    h: Math.round(h * k),
    // where it sits on the current render (R1 only), for "Cargar plano actual"
    origin: src === "R1" ? { x: x0, y: y0 } : null,
  });
}
for (const [id, label, kind, file, crop, width] of MODELS) {
  let img = sharp(file);
  if (crop) img = sharp(await img.extract({ left: crop[0], top: crop[1], width: crop[2] - crop[0], height: crop[3] - crop[1] }).png().toBuffer());
  // trim transparent margins, then keep the browser light (max 900 px wide)
  const trimmed = await img.trim().png().toBuffer();
  const meta = await sharp(trimmed).metadata();
  // WebP keeps the transparency at a fraction of the PNG size (the palette loads them all)
  await sharp(trimmed).resize({ width: Math.min(900, meta.width) }).webp({ quality: 85 }).toFile(out + id + ".webp");
  manifest.push({ id, label, kind, src: "/editor/pieces/" + id + ".webp", w: width, h: Math.round((width * meta.height) / meta.width), origin: null });
}
writeFileSync(out + "manifest.json", JSON.stringify(manifest, null, 1));
console.log(manifest.length, "pieces");
