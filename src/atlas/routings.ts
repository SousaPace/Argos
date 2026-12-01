/**
 * The ERP routings of a part. Atlas's catalog (data/source/bd_inicial_trazabilidad.xlsx) was built
 * from the ERP "Routing Detail" with every routing of a part (STANDARD + ALTERNATE / ALTERN /
 * PCASTRTG) merged into one route: 28 of 416 parts show doubled steps (RB09908: 16 steps instead of
 * 8, found 2026-11-18). Until Atlas fixes its import, Argos splits them again from that same ERP
 * export (data/erp-routings.json, written by `pnpm routings:import`). Pure: client-safe.
 */
import type { PartRoute, PartRouteStep, PartRouting } from "./part-route";

export type ErpOperation = { seq: number; operation: string };

/** Part number → routing code → its operations; only parts with more than one routing. */
export type ErpRoutings = Record<string, Record<string, ErpOperation[]>>;

const code = (text: string) => text.trim().toUpperCase();

/**
 * Rows of the ERP "Routing Detail" sheet (header first: Product, Rtgcode, Rtgseq, Operation…) →
 * the routings of every part that has more than one, operations in Rtgseq order.
 */
export function routingsFromRows(rows: unknown[][]): ErpRoutings {
  const [header, ...data] = rows;
  const col = (name: string) => {
    const i = (header ?? []).findIndex((h) => String(h ?? "").trim() === name);
    if (i < 0) throw new Error(`Routing Detail: falta la columna "${name}"`);
    return i;
  };
  const [product, rtgcode, rtgseq, operation] = ["Product", "Rtgcode", "Rtgseq", "Operation"].map(
    col,
  );
  const all: ErpRoutings = {};
  for (const r of data) {
    const part = String(r[product] ?? "").trim();
    const routing = code(String(r[rtgcode] ?? ""));
    const op = code(String(r[operation] ?? ""));
    const seq = Number(r[rtgseq]);
    if (!part || !routing || !op || !Number.isFinite(seq)) continue;
    ((all[part] ??= {})[routing] ??= []).push({ seq, operation: op });
  }
  const out: ErpRoutings = {};
  for (const [part, routings] of Object.entries(all)) {
    if (Object.keys(routings).length < 2) continue;
    for (const ops of Object.values(routings)) ops.sort((a, b) => a.seq - b.seq);
    out[part] = routings;
  }
  return out;
}

/**
 * Each ERP routing of the part as its own steps, STANDARD first. Names, departments and flags come
 * from the Atlas step with the same process code; steps are numbered 1… within the routing.
 */
export function splitRoutings(
  steps: PartRouteStep[],
  routings: Record<string, ErpOperation[]>,
): PartRouting[] {
  const byCode = new Map<string, PartRouteStep>();
  for (const s of steps) if (!byCode.has(code(s.processCode))) byCode.set(code(s.processCode), s);
  return Object.entries(routings)
    .sort(([a], [b]) => (a === "STANDARD" ? -1 : b === "STANDARD" ? 1 : a.localeCompare(b)))
    .map(([routing, ops]) => ({
      code: routing,
      steps: ops.map((op, i): PartRouteStep => {
        const atlas = byCode.get(op.operation);
        return {
          sequence: i + 1,
          processCode: op.operation,
          processName: atlas?.processName ?? null,
          department: atlas?.department ?? null,
          requiresQualitySeal: atlas?.requiresQualitySeal ?? false,
          stepClass: atlas?.stepClass ?? "REVIEW_REQUIRED",
        };
      }),
    }));
}

/** The route as one routing shows it (`code` unknown or absent = the first: STANDARD). */
export function routeWith(route: PartRoute, routing: string | null): PartRoute {
  const chosen = route.routings?.find((r) => r.code === routing) ?? route.routings?.[0];
  return chosen ? { ...route, steps: chosen.steps } : route;
}
