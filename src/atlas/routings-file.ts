import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ErpRoutings } from "./routings";

/** Written by `pnpm routings:import` from the ERP "Routing Detail" export. */
export const ROUTINGS_FILE = path.join(process.cwd(), "data", "erp-routings.json");

/** The parts with more than one ERP routing; {} when the file has not been imported yet. */
export async function readErpRoutings(): Promise<ErpRoutings> {
  try {
    const file = JSON.parse(await readFile(ROUTINGS_FILE, "utf8")) as { parts?: ErpRoutings };
    return file.parts ?? {};
  } catch {
    return {};
  }
}
