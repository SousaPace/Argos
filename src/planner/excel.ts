/**
 * Molds from the plant's Excel "Db personal.xlsm", sheet "Sheet1" (one row per mold × part:
 * NUM. DE MOLDE, NUM. DE PARTE, Numero de cavidades, …, Tiros por hora std B&L). A mold appears in
 * several rows; when its rows disagree the figure is left EMPTY with a note, never picked. Pure.
 */
import type { MoldRate } from "./schedule";

const COLUMNS = {
  die: "NUM. DE MOLDE",
  part: "NUM. DE PARTE",
  cavities: "Numero de cavidades",
  shots: "Tiros por hora std B&L",
} as const;

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** A positive number, or null for empty / 0 / text. */
function positive(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(text(v));
  return text(v) !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/** `rows[0]` = header row. */
export function moldsFromSheet(rows: unknown[][]): MoldRate[] {
  const header = (rows[0] ?? []).map(text);
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`The sheet has no "${name}" column`);
    return i;
  };
  const c = {
    die: col(COLUMNS.die),
    part: col(COLUMNS.part),
    cavities: col(COLUMNS.cavities),
    shots: col(COLUMNS.shots),
  };
  const byDie = new Map<string, { parts: Set<string>; cav: Set<string>; shots: Set<string> }>();
  for (const r of rows.slice(1)) {
    const die = text(r[c.die]);
    if (!die) continue;
    const m = byDie.get(die) ?? { parts: new Set(), cav: new Set(), shots: new Set() };
    byDie.set(die, m);
    // one cell can hold several part numbers: "C182235770002-P / C187243610001-P"
    for (const part of text(r[c.part]).split(/\s+\/\s+|,/))
      if (part.trim()) m.parts.add(part.trim());
    if (text(r[c.cavities])) m.cav.add(text(r[c.cavities]));
    if (text(r[c.shots])) m.shots.add(text(r[c.shots]));
  }
  return [...byDie]
    .map(([dieId, m]) => {
      const notes: string[] = [];
      const one = (values: Set<string>, what: string) => {
        if (values.size === 0) {
          notes.push(`Excel sin ${what}`);
          return null;
        }
        if (values.size > 1) {
          notes.push(`Excel con valores distintos de ${what}: ${[...values].join(", ")}`);
          return null;
        }
        const n = positive([...values][0]);
        if (n === null) notes.push(`Excel con ${what} = ${[...values][0]}`);
        return n;
      };
      return {
        dieId,
        partNumbers: [...m.parts].sort(),
        cavities: one(m.cav, "cavidades"),
        shotsPerHour: one(m.shots, "tiros por hora"),
        source: "excel" as const,
        note: notes.length ? notes.join(" · ") : null,
      };
    })
    .sort((a, b) => a.dieId.localeCompare(b.dieId));
}
