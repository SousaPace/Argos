import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isLayout, type Layout, type Piece } from "@/editor/layout";

/** The plan saved from the editor ("Guardar como plano oficial") and the images of its pieces. */
export type OfficialPlan = { layout: Layout; pieces: Piece[] };

/**
 * Reads data/plant-layout.json (written by /api/layout) at request time, so a save in the editor
 * shows on the live map at its next refresh. null = no plan saved yet (or unreadable): the map
 * falls back to the old render.
 */
export async function getOfficialPlan(): Promise<OfficialPlan | null> {
  try {
    const [layout, pieces] = await Promise.all([
      readFile(path.join(process.cwd(), "data/plant-layout.json"), "utf8").then(JSON.parse),
      readFile(path.join(process.cwd(), "public/editor/pieces/manifest.json"), "utf8").then(
        JSON.parse,
      ),
    ]);
    return isLayout(layout) && Array.isArray(pieces) ? { layout, pieces } : null;
  } catch {
    return null;
  }
}
