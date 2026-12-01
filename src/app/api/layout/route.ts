import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { isLayout } from "@/editor/layout";
import { denied } from "@/auth/session";

/**
 * The official plant layout (data/plant-layout.json), read and saved by the layout editor.
 * GET  → the saved layout, or 404 when none was saved yet.
 * POST → saves it. No key since 2026-11-04 (the plant asked to drop it): anyone on the plant
 *        network can save. Every save keeps the previous version in data/layout-history/.
 */
export const dynamic = "force-dynamic";

const DIR = path.join(process.cwd(), "data");
const FILE = path.join(DIR, "plant-layout.json");
const HISTORY = path.join(DIR, "layout-history");

export async function GET() {
  try {
    return new Response(await readFile(FILE, "utf8"), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "Todavía no hay un plano guardado." }, { status: 404 });
  }
}

export async function POST(request: NextRequest) {
  const no = await denied("layout.edit");
  if (no) return no;
  const body: unknown = await request.json().catch(() => null);
  if (!isLayout(body)) return Response.json({ error: "Plano inválido." }, { status: 400 });
  const layout = { ...body, savedAt: new Date().toISOString() };
  await mkdir(HISTORY, { recursive: true });
  // keep the version being replaced
  await copyFile(FILE, path.join(HISTORY, `plant-layout-${Date.now()}.json`)).catch(() => {});
  await writeFile(FILE, JSON.stringify(layout, null, 1));
  return Response.json({
    ok: true,
    savedAt: layout.savedAt,
    items: layout.items.length,
    paths: layout.paths.length,
  });
}
