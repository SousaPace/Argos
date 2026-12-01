/**
 * Exceptions of the program (Argos 2.0, 2026-12-01): the orders that need someone's attention,
 * read from what planAll already computed (never recomputed, never changed):
 * - sinRate: the order's own mold has no rate on its machine (planMachine leaves `rate` null and
 *   `problem` = the reason);
 * - bloqueada: it has a rate but runs after an order without one, so its start is unknown
 *   (`rate` set and `problem` set);
 * - tarde: it ends after the end of its due day (`late`);
 * - sinMaquina: it has no machine yet (not in the plans at all). Its rate status is only shown
 *   (`rateFor` with no machine = the mold's default), it does not classify it further.
 * An order may fall in more than one category, so the counts are never added into a total.
 * Pure: client-safe.
 */
import {
  rateFor,
  type Planned,
  type PlannerOrder,
  type Rate,
  type RateTables,
} from "./schedule";

export type ExceptionKind = "sinRate" | "bloqueada" | "tarde" | "sinMaquina";

/** Order of the chips and of the detail list: what blocks dates first, then lateness. */
export const EXCEPTION_KINDS: ExceptionKind[] = ["sinRate", "bloqueada", "tarde", "sinMaquina"];

export type PlannerException = {
  kind: ExceptionKind;
  order: PlannerOrder;
  /** The machine it is planned on (null = sin máquina). */
  machine: string | null;
  /**
   * Why: the planner's own text (`Planned.problem`) for sinRate / bloqueada; for sinMaquina the
   * reason its mold has no rate, if it has none; null for tarde (its end date says it).
   */
  problem: string | null;
  /** Planned end (wall-clock ms), for tarde. */
  end: number | null;
  /** For bloqueada: the first order without a rate ahead of it on its machine. */
  blockedBy: PlannerOrder | null;
  /** The order's mold is in the molds table (so it can be looked up there). */
  moldInTable: boolean;
  /** For sinMaquina: the mold's default rate when it has one (information only). */
  rate: Rate | null;
};

export type ExceptionSummary = {
  rows: PlannerException[];
  counts: Record<ExceptionKind, number>;
  /** Orders with a machine but no dates (the planner's "sin fecha"): Planned.problem set. */
  noDates: number;
};

const byMachine = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

/**
 * Classifies the exceptions of `plans` (planAll of `orders`) and of the orders without a machine.
 * Rows go by category, then machine (DCM 3 before DCM 12), then the order the machine runs them;
 * orders without a machine by id.
 */
export function classifyExceptions(
  plans: Map<string, Planned[]>,
  orders: PlannerOrder[],
  tables: RateTables,
): ExceptionSummary {
  const rows: PlannerException[] = [];
  let noDates = 0;
  const base = (order: PlannerOrder, machine: string | null) => ({
    order,
    machine,
    problem: null,
    end: null,
    blockedBy: null,
    moldInTable: order.dieId !== null && tables.molds.has(order.dieId),
    rate: null,
  });

  for (const machine of [...plans.keys()].sort(byMachine)) {
    let firstMissing: PlannerOrder | null = null;
    for (const p of plans.get(machine) ?? []) {
      if (p.problem) noDates++;
      if (p.problem && p.rate === null) {
        firstMissing ??= p.order;
        rows.push({ ...base(p.order, machine), kind: "sinRate", problem: p.problem });
      } else if (p.problem) {
        rows.push({
          ...base(p.order, machine),
          kind: "bloqueada",
          problem: p.problem,
          blockedBy: firstMissing,
        });
      }
      if (p.late) rows.push({ ...base(p.order, machine), kind: "tarde", end: p.end });
    }
  }

  for (const o of [...orders].filter((x) => !x.machine).sort((a, b) => a.id - b.id)) {
    const rate = rateFor(o.dieId, null, tables);
    rows.push({
      ...base(o, null),
      kind: "sinMaquina",
      problem: "missing" in rate ? rate.missing : null,
      rate: "missing" in rate ? null : rate,
    });
  }

  const rank = (k: ExceptionKind) => EXCEPTION_KINDS.indexOf(k);
  // stable sort: inside a category the order above (machine, then queue / id) is kept
  rows.sort((a, b) => rank(a.kind) - rank(b.kind));
  const counts = { sinRate: 0, bloqueada: 0, tarde: 0, sinMaquina: 0 };
  for (const r of rows) counts[r.kind]++;
  return { rows, counts, noDates };
}
