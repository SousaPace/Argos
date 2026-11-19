/**
 * Where to put a box being captured (2026-11-17, plant request): a numbered rack position of the
 * box's own zone (FG → sides F–M, WIP → sides A–E) with room left. First the positions already
 * holding the same part number (keeps a part together), fullest first so positions get completed;
 * then empty positions, in side and number order. Only a suggestion: the capture may go anywhere.
 * Pure: client-safe.
 */
import { BOXES_PER_POSITION, RACK_POSITIONS, zoneOf, type Rack, type WarehouseBox } from "./racks";

export type Suggestion = {
  rack: string;
  side: string;
  position: number;
  /** Boxes already there, and how many of them are this part. */
  used: number;
  samePart: number;
};

export function suggestPlaces(
  kind: "WIP" | "FG",
  partNumber: string | null,
  racks: Rack[],
  boxes: WarehouseBox[],
  max = 3,
): Suggestion[] {
  const part = partNumber?.trim().toUpperCase() || null;
  const count = new Map<string, { used: number; samePart: number }>();
  for (const b of boxes) {
    if (!b.position) continue;
    const key = `${b.rack}|${b.side}|${b.position}`;
    const c = count.get(key) ?? { used: 0, samePart: 0 };
    c.used++;
    if (part && b.partNumber?.toUpperCase() === part) c.samePart++;
    count.set(key, c);
  }
  const all: Suggestion[] = [];
  for (const r of racks)
    for (const side of r.sides) {
      if (!zoneOf(r.name, side)?.accepts.includes(kind)) continue;
      for (let position = 1; position <= RACK_POSITIONS; position++) {
        const c = count.get(`${r.name}|${side}|${position}`) ?? { used: 0, samePart: 0 };
        if (c.used < BOXES_PER_POSITION) all.push({ rack: r.name, side, position, ...c });
      }
    }
  const withPart = all
    .filter((s) => s.samePart > 0)
    .sort((a, b) => b.used - a.used || a.side.localeCompare(b.side) || a.position - b.position);
  const empty = all
    .filter((s) => s.used === 0)
    .sort((a, b) => a.side.localeCompare(b.side) || a.position - b.position);
  return [...withPart, ...empty].slice(0, max);
}
