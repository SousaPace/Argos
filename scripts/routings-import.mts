/**
 * Saves the ERP routings of the parts that have more than one (STANDARD, ALTERNATE, ALTERN,
 * PCASTRTG…) to data/erp-routings.json, so the route panel can show each one apart (Atlas merged
 * them; see src/atlas/routings.ts). pnpm routings:import [path to "Routing Detail.XLSX"].
 * Read-only on the Excel.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { routingsFromRows } from "../src/atlas/routings";

const file = process.argv[2] ?? "/mnt/c/Users/q6ujxs1/Downloads/Routing Detail.XLSX";
const rows = await sheetRows(file);
const parts = routingsFromRows(rows);
const out = path.join(import.meta.dirname, "..", "data", "erp-routings.json");
await writeFile(
  out,
  JSON.stringify(
    { source: path.basename(file), importedAt: new Date().toISOString(), parts },
    null,
    1,
  ),
);
const kinds = new Map<string, number>();
for (const r of Object.values(parts)) {
  const k = Object.keys(r).sort().join(" + ");
  kinds.set(k, (kinds.get(k) ?? 0) + 1);
}
console.log(`${Object.keys(parts).length} partes con más de una ruta → ${out}`);
for (const [k, n] of kinds) console.log(`  · ${k}: ${n}`);

/**
 * The first sheet's rows. The ERP export names its sheet xl/worksheets/Sheet1.xml, which exceljs
 * does not find (it reads 0 sheets), so the XML is read directly.
 */
async function sheetRows(xlsx: string): Promise<unknown[][]> {
  const zip = await JSZip.loadAsync(await readFile(xlsx));
  const sheet = Object.keys(zip.files)
    .filter((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n))
    .sort()[0];
  if (!sheet) throw new Error(`${xlsx} no tiene hojas`);
  const text = (xml: string) =>
    xml
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
  const shared = [
    ...((await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "").matchAll(
      /<si>([\s\S]*?)<\/si>/g,
    ),
  ].map((m) => text(m[1]));
  const xml = await zip.file(sheet)!.async("string");
  const column = (ref: string) =>
    [...ref.replace(/\d+$/, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const values: unknown[] = [];
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1];
      if (!ref) continue;
      const type = /\bt="([^"]+)"/.exec(c[1])?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] ?? "")?.[1];
      values[column(ref)] =
        type === "s"
          ? shared[Number(v)]
          : type === "inlineStr"
            ? text(c[2] ?? "")
            : type === "str"
              ? text(v ?? "")
              : v === undefined
                ? null
                : Number(v);
    }
    return values;
  });
}
