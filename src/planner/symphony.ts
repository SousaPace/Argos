/**
 * Reads, for every machine, the die mounted NOW and its figures from the die cast monitoring
 * screen (Symphony): the live feed gives die and part, the per-machine detail report
 * (`reports/detail/downtime.aspx`) gives "Std Rate" (pieces/h) and "Cavities". Symphony only knows
 * the CURRENT die of each machine, so every read adds what is mounted that day. Read-only.
 */
import type { Pool } from "pg";
import { getMachineStatus } from "../symphony/fetch";
import type { MachineRate, MoldRate } from "./schedule";
import { upsertMachineRate, upsertMolds } from "./store";

/** "Std Rate: 600 Cavities: 4" out of the detail report's HTML. */
export function parseDetailRate(html: string): { piecesPerHour: number; cavities: number } | null {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;?/g, " ")
    .replace(/\s+/g, " ");
  const m = /Std Rate:\s*([\d.]+)\s*Cavities:\s*(\d+)/.exec(text);
  if (!m) return null;
  const piecesPerHour = Number(m[1]);
  const cavities = Number(m[2]);
  return piecesPerHour > 0 && cavities > 0 ? { piecesPerHour, cavities } : null;
}

export type SyncResult = {
  read: { machine: string; dieId: string; cavities: number; piecesPerHour: number }[];
  skipped: { machine: string; why: string }[];
};

export async function syncFromSymphony(db: Pool, today: string): Promise<SyncResult> {
  const base = process.env.SYMPHONY_URL;
  if (!base) throw new Error("SYMPHONY_URL is not set");
  const feed = await getMachineStatus();
  if (!feed) throw new Error("Symphony no respondió");
  const [y, m, d] = today.split("-");
  const date = `${Number(m)}-${Number(d)}-${y}`;
  const result: SyncResult = { read: [], skipped: [] };
  for (const machine of feed.machines) {
    const name = machine.name.trim();
    const dieId = machine.detail.dieId;
    if (!dieId || dieId === "MUESTRAS") {
      result.skipped.push({
        machine: name,
        why: dieId ? "molde de muestras" : "sin molde montado",
      });
      continue;
    }
    let figures: ReturnType<typeof parseDetailRate> = null;
    try {
      const res = await fetch(
        new URL(
          `reports/detail/downtime.aspx?serial=${encodeURIComponent(machine.ser)}&date=${date}`,
          base,
        ),
        { cache: "no-store", signal: AbortSignal.timeout(60_000) },
      );
      if (res.ok) figures = parseDetailRate(await res.text());
    } catch {
      // counted as skipped below
    }
    if (!figures) {
      result.skipped.push({ machine: name, why: `${dieId}: Symphony no da rate ni cavidades` });
      continue;
    }
    const rate: MachineRate = {
      dieId,
      machine: name,
      cavities: figures.cavities,
      shotsPerHour: figures.piecesPerHour / figures.cavities,
      source: "symphony",
    };
    await upsertMachineRate(db, rate);
    // the mold also gets these figures as its default when it has none yet
    const mold: MoldRate = {
      dieId,
      partNumbers: machine.part ? [machine.part] : [],
      cavities: rate.cavities,
      shotsPerHour: rate.shotsPerHour,
      source: "symphony",
      note: `Leído de Symphony en ${name} el ${today}`,
    };
    await upsertMolds(db, [mold]);
    result.read.push({ machine: name, dieId, ...figures });
  }
  return result;
}
