/**
 * Filtering and paging of the box list on the capture screen. Pure: client-safe.
 */
import { missingFields, type WarehouseBox } from "./racks";

/** Rows per page of the box list (asked by the plant, 2026-11-06). */
export const PAGE_SIZE = 30;

/** "" in any field means "all". */
export type BoxFilter = {
  kind: "" | "FG" | "WIP";
  rack: string;
  side: string;
  data: "" | "complete" | "incomplete";
  /** Free text over part number, rack, position, shop order and kind. */
  text: string;
};

export const NO_FILTER: BoxFilter = {
  kind: "",
  rack: "",
  side: "",
  data: "",
  text: "",
};

export function filterBoxes(boxes: WarehouseBox[], f: BoxFilter): WarehouseBox[] {
  const text = f.text.trim().toLowerCase();
  return boxes.filter((b) => {
    if (f.kind && b.kind !== f.kind) return false;
    if (f.rack && b.rack !== f.rack) return false;
    if (f.side && b.side !== f.side) return false;
    if (f.data) {
      const incomplete = missingFields(b).length > 0;
      if (incomplete !== (f.data === "incomplete")) return false;
    }
    if (!text) return true;
    return `${b.partNumber ?? ""} ${b.rack} ${b.side}${b.position ?? ""} ${b.shopOrder ?? ""} ${b.kind}`
      .toLowerCase()
      .includes(text);
  });
}

export type Page<T> = {
  rows: T[];
  page: number;
  pages: number;
  from: number;
  to: number;
};

/** Page `page` (1-based, clamped to the pages that exist) of `rows`. */
export function paginate<T>(rows: T[], page: number, size = PAGE_SIZE): Page<T> {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  const slice = rows.slice(start, start + size);
  return {
    rows: slice,
    page: p,
    pages,
    from: slice.length ? start + 1 : 0,
    to: start + slice.length,
  };
}
