/**
 * The ERP's "Molding Schedule report" (Schedule By Date By Operation): one row per open shop order
 * per operation. Only die cast operations are planned here: "42H" + tonnage + machine number, e.g.
 * 42H0643 = 600 t, DCM 43; 42H1237 = 1200 t, DCM 37 (checked 2026-11-09 against the machine
 * groups by tonnage in Sampras: all 23 codes of the report match). Other operations (CNC, trim,
 * inspection…) are left out. Pure: client-safe.
 */
import { PLANNER_MACHINES } from "./machines";

const COLUMNS = {
  operation: "Operation",
  shopOrder: "Order Item",
  start: "StartDate",
  time: "Time",
  part: "Product",
  description: "Description",
  tool: "Tool",
  cavity: "Cavity",
  scheduled: "Sched Qty",
  toMake: "Qty to Make",
  hours: "Mach Hrs Remain",
} as const;

export type ErpRow = {
  shopOrder: string;
  operation: string;
  /** "DCM 43"; null = not a die cast operation, or a machine the planner does not know. */
  machine: string | null;
  partNumber: string;
  description: string;
  dieId: string | null;
  cavities: number | null;
  scheduled: number;
  /** Pieces still to make: the quantity planned. */
  toMake: number;
  machineHours: number | null;
  /** "2026-11-05" */
  startDate: string | null;
  /** "06:00" */
  startTime: string | null;
};

/** "42H0643" → "DCM 43" (null when it is not a die cast operation). */
export function machineFromOperation(op: string): string | null {
  const m = /^42H(\d{2})(\d{2})$/.exec(op.trim());
  if (!m) return null;
  const name = `DCM ${Number(m[2])}`;
  return PLANNER_MACHINES.includes(name) ? name : null;
}

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const number = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(text(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
function day(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = text(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return iso.slice(1).join("-");
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  return us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : null;
}

/** All rows of the report (any operation); throws when the sheet is not that report. */
export function parseErpSchedule(rows: unknown[][]): ErpRow[] {
  const headerAt = rows.findIndex((r) => r.map(text).includes(COLUMNS.operation));
  if (headerAt < 0)
    throw new Error(
      'No parece el reporte "Molding Schedule" (Schedule By Date By Operation): falta la columna Operation.',
    );
  const header = rows[headerAt].map(text);
  const col = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, name]) => {
      const i = header.indexOf(name);
      if (i < 0) throw new Error(`Al reporte le falta la columna "${name}".`);
      return [k, i];
    }),
  ) as Record<keyof typeof COLUMNS, number>;
  return rows
    .slice(headerAt + 1)
    .filter((r) => text(r[col.operation]) && text(r[col.shopOrder]))
    .map((r) => {
      const operation = text(r[col.operation]);
      const cavities = number(r[col.cavity]);
      return {
        shopOrder: text(r[col.shopOrder]),
        operation,
        machine: machineFromOperation(operation),
        partNumber: text(r[col.part]),
        description: text(r[col.description]),
        dieId: text(r[col.tool]) || null,
        cavities: cavities && cavities > 0 ? cavities : null,
        scheduled: number(r[col.scheduled]) ?? 0,
        toMake: Math.round(number(r[col.toMake]) ?? 0),
        machineHours: number(r[col.hours]),
        startDate: day(r[col.start]),
        startTime: /^\d{4}$/.test(text(r[col.time]))
          ? `${text(r[col.time]).slice(0, 2)}:${text(r[col.time]).slice(2)}`
          : null,
      };
    });
}

export type ImportPlan = {
  /** Die cast rows to add as orders. */
  add: ErpRow[];
  /** Shop orders already in the plan: left as they are. */
  existing: ErpRow[];
  /** Rows that are not planned here, with why. */
  skipped: { row: ErpRow; why: string }[];
};

export function planImport(rows: ErpRow[], knownShopOrders: Set<string>): ImportPlan {
  const plan: ImportPlan = { add: [], existing: [], skipped: [] };
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.machine)
      plan.skipped.push({
        row,
        why: /^42H/.test(row.operation)
          ? `Máquina ${row.operation} no está en la lista de DCM`
          : "No es operación de die cast",
      });
    else if (row.toMake <= 0) plan.skipped.push({ row, why: "Ya no faltan piezas" });
    else if (knownShopOrders.has(row.shopOrder) || seen.has(row.shopOrder)) plan.existing.push(row);
    else {
      seen.add(row.shopOrder);
      plan.add.push(row);
    }
  }
  return plan;
}
