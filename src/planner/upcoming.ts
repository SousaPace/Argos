/**
 * Upcoming mold changes for the map (2026-12-01, plant request): for each machine, the first order
 * of the Planeador's program that is not over yet and needs a DIFFERENT mold than the one Symphony
 * says is mounted now. It reads the program as it is (planAll, same dates as the Gantt): nothing is
 * recalculated or reordered, and it is a plan, not a confirmed change. Only changes WITH a planned
 * date are listed (plant request 2026-12-01): an order without a rate has no date, and every order
 * after it on the machine has none either, so no dated change hides behind an undated one.
 * Pure: client-safe.
 *
 * Times are the planner's wall-clock ms (see calendar.ts / now.ts).
 */
import type { Planned, PlannerOrder } from "./schedule";

export type UpcomingMoldChange = {
  machine: string;
  orderId: number;
  partNumber: string;
  quantity: number;
  urgency: PlannerOrder["urgency"];
  /** Mold Symphony reports mounted now; null = unknown (machine not reported or no die read). */
  fromDie: string | null;
  /** Mold the order needs; null = the order has no mold chosen yet. */
  toDie: string | null;
  /** Planned start (wall clock). */
  start: number;
  /** The planned start already passed and that mold is still not mounted. */
  overdue: boolean;
};

/** "DCM  7" / "dcm7" → "DCM 7": the planner and Symphony write machine names the same way, but
 * a stray space must not hide a machine. */
export function machineKey(name: string): string {
  return name.toUpperCase().replace(/\s+/g, "").replace(/^DCM/, "DCM ");
}

const sameDie = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * One entry per machine at most: its NEXT mold change. Orders already over (end ≤ now) are skipped;
 * orders on the mounted mold are the current run and are skipped too. With the mounted mold unknown
 * the next unfinished order is listed with fromDie null (a change cannot be ruled out). A machine
 * whose next change has no date is left out. Sorted by start, then by machine number.
 */
export function upcomingMoldChanges(
  plans: Map<string, Planned[]>,
  mounted: Map<string, string | null>,
  wallNow: number,
): UpcomingMoldChange[] {
  const out: UpcomingMoldChange[] = [];
  for (const [machine, planned] of plans) {
    const key = machineKey(machine);
    const fromDie = mounted.has(key) ? (mounted.get(key) ?? null) : null;
    const next = planned.find(
      (p) => (p.end === null || p.end > wallNow) && !sameDie(fromDie, p.order.dieId),
    );
    if (!next || next.start === null) continue;
    out.push({
      machine,
      orderId: next.order.id,
      partNumber: next.order.partNumber,
      quantity: next.order.quantity,
      urgency: next.order.urgency,
      fromDie,
      toDie: next.order.dieId,
      start: next.start,
      overdue: next.start <= wallNow,
    });
  }
  const num = (m: string) => Number(/\d+/.exec(m)?.[0] ?? Infinity);
  return out.sort((a, b) => a.start - b.start || num(a.machine) - num(b.machine));
}
