/**
 * Draws the official plant plan (data/plant-layout.json, the same geometry as the live map) as a
 * static engineering blueprint for the login screen: public/brand/plant-blueprint.svg.
 *
 *   pnpm exec tsx scripts/make-login-blueprint.mts
 *
 * Geometry only: buildings, walls, fences, aisles, areas and machines in their real positions and
 * rotations. NO text, names, part numbers, boxes, pallets, trucks or any live data, so it is safe
 * to show before login and the login page never loads the map or queries Symphony / Atlas.
 * Re-run it after the plan changes in /editor.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Item, Layout, Path } from "../src/editor/layout";
import { BLUEPRINT as B } from "../src/ui/tokens";

const root = process.cwd();
const layout = JSON.parse(readFileSync(path.join(root, "data/plant-layout.json"), "utf8")) as Layout;
const manifest = JSON.parse(
  readFileSync(path.join(root, "public/editor/pieces/manifest.json"), "utf8"),
) as { id: string; kind: "machine" | "area" | "door" | "vehicle" | "prop" }[];
const kindOf = new Map(manifest.map((p) => [p.id, p.kind]));

const r = (n: number) => Math.round(n);
const pts = (p: Path) => p.points.map((q) => `${r(q.x)},${r(q.y)}`).join(" ");

const drawn = layout.items.filter((i) => ["machine", "area", "door"].includes(kindOf.get(i.piece) ?? ""));
// Framed like the live map when it opens (HOME_VIEW in src/app/plant-map.tsx): the production
// hall the plant knows, landscape. The rest of the plan is clipped by a drawing-sheet border.
const HOME_VIEW = { x: 847, y: 494, w: 1971, h: 1328 };
const pad = 70;
const [x0, y0, x1, y1] = [
  HOME_VIEW.x,
  HOME_VIEW.y,
  HOME_VIEW.x + HOME_VIEW.w,
  HOME_VIEW.y + HOME_VIEW.h,
];
const vb = { x: r(x0 - pad), y: r(y0 - pad), w: r(x1 - x0 + 2 * pad), h: r(y1 - y0 + 2 * pad) };

const rotate = (i: Item) =>
  i.rot ? ` transform="rotate(${i.rot} ${r(i.x + i.w / 2)} ${r(i.y + i.h / 2)})"` : "";

const plan: string[] = [];
const dims: string[] = [];
// floor: buildings (filled), then aisles as quiet bands, then the thin floor lines
for (const p of layout.paths.filter((p) => p.kind === "building"))
  plan.push(
    `<polygon points="${pts(p)}" fill="${B.surface}" stroke="${B.outline}" stroke-width="4" stroke-linejoin="round"/>`,
  );
for (const p of layout.paths.filter((p) => p.kind === "walk"))
  plan.push(
    `<polyline points="${pts(p)}" fill="none" stroke="${B.secondary}" stroke-opacity="0.55" stroke-width="22" stroke-linecap="square"/>`,
  );
for (const p of layout.paths.filter((p) => p.kind === "forklift"))
  plan.push(
    `<polyline points="${pts(p)}" fill="none" stroke="${B.muted}" stroke-width="3" stroke-dasharray="18 12"/>`,
  );
for (const p of layout.paths.filter((p) => p.kind === "yellow"))
  plan.push(
    `<polyline points="${pts(p)}" fill="none" stroke="${B.muted}" stroke-opacity="0.45" stroke-width="2"/>`,
  );
// areas: outlined rooms
for (const i of drawn.filter((i) => kindOf.get(i.piece) === "area"))
  plan.push(
    `<rect x="${r(i.x)}" y="${r(i.y)}" width="${r(i.w)}" height="${r(i.h)}" fill="${B.surface}" fill-opacity="0.7" stroke="${B.muted}" stroke-width="3"${rotate(i)}/>`,
  );
// machines: body + inner frame; die cast machines get a connection point (they report live)
for (const i of drawn.filter((i) => kindOf.get(i.piece) === "machine")) {
  const inset = Math.min(i.w, i.h) * 0.2;
  plan.push(
    `<g${rotate(i)}><rect x="${r(i.x)}" y="${r(i.y)}" width="${r(i.w)}" height="${r(i.h)}" rx="4" fill="${B.surface}" stroke="${B.outline}" stroke-width="3"/>` +
      `<rect x="${r(i.x + inset)}" y="${r(i.y + inset)}" width="${r(i.w - 2 * inset)}" height="${r(i.h - 2 * inset)}" fill="none" stroke="${B.secondary}" stroke-width="2"/>` +
      (i.piece === "maquina"
        ? `<circle cx="${r(i.x + i.w - inset / 2)}" cy="${r(i.y + inset / 2)}" r="7" fill="${B.accent}"/>`
        : "") +
      `</g>`,
  );
}
// doors: short accent marks
for (const i of drawn.filter((i) => kindOf.get(i.piece) === "door"))
  plan.push(
    `<rect x="${r(i.x)}" y="${r(i.y)}" width="${r(i.w)}" height="${r(i.h)}" fill="none" stroke="${B.accent}" stroke-width="4"${rotate(i)}/>`,
  );
// barriers over everything: walls solid, fences and railings dashed
for (const p of layout.paths.filter((p) => p.kind === "wall"))
  plan.push(
    `<polyline points="${pts(p)}" fill="none" stroke="${B.outline}" stroke-width="8" stroke-linecap="square" stroke-linejoin="miter"/>`,
  );
for (const p of layout.paths.filter((p) => p.kind === "fence" || p.kind === "railing"))
  plan.push(
    `<polyline points="${pts(p)}" fill="none" stroke="${B.outline}" stroke-width="3" stroke-dasharray="10 8"/>`,
  );
// technical dimension lines along the top and left edges (drawing convention, no figures)
const tick = (x1: number, y1: number, x2: number, y2: number) =>
  `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${B.muted}" stroke-width="2"/>`;
const ty = y0 - pad / 2;
const lx = x0 - pad / 2;
dims.push(tick(x0, ty, x1, ty), tick(x0, ty - 14, x0, ty + 14), tick(x1, ty - 14, x1, ty + 14));
dims.push(tick(lx, y0, lx, y1), tick(lx - 14, y0, lx + 14, y0), tick(lx - 14, y1, lx + 14, y1));
// corner registration marks of the sheet
for (const [cx, cy] of [
  [x0, y0],
  [x1, y0],
  [x0, y1],
  [x1, y1],
])
  dims.push(`<circle cx="${cx}" cy="${cy}" r="6" fill="${B.accent}"/>`);

const sheet = `x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${vb.w}" height="${vb.h}" fill="none">
<!-- Orion Castings plant, official plan ${layout.savedAt ?? ""}: generated by scripts/make-login-blueprint.mts -->
<defs><clipPath id="sheet"><rect ${sheet}/></clipPath></defs>
<g clip-path="url(#sheet)">
${plan.join("\n")}
</g>
<rect ${sheet} stroke="${B.muted}" stroke-width="2"/>
${dims.join("\n")}
</svg>
`;
writeFileSync(path.join(root, "public/brand/plant-blueprint.svg"), svg);
console.log(
  `plant-blueprint.svg: ${vb.w}×${vb.h}, ${plan.length} shapes, ${(svg.length / 1024).toFixed(0)} KB`,
);
