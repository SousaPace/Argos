/**
 * Machine planner logic (rules given by the plant, 2026-11-09):
 * - pieces/h = shots/h × cavities of the mold; a figure measured on that machine wins over the
 *   mold's default; no figure → the order is warned and gets no dates (never guessed);
 * - each machine runs its orders one after the other, none before its `startOn` day, 24 h
 *   Monday–Saturday at 100 % of the standard rate;
 * - urgency only marks and alerts; `recommend` reorders only when the user asks for it.
 * Pure: client-safe.
 */
import { DAY_MS, addWorkingHours, dayStart, nextWorking, workingHoursBetween } from "./calendar";

export type Urgency = "alta" | "media" | "baja";
export const URGENCIES: Urgency[] = ["alta", "media", "baja"];
export const URGENCY_LABEL: Record<Urgency, string> = {
  alta: "Alta",
  media: "Media",
  baja: "Baja",
};

export type RateSource = "excel" | "symphony" | "manual";
export const SOURCE_LABEL: Record<RateSource, string> = {
  excel: "Excel",
  symphony: "Symphony",
  manual: "Manual",
};

export type PlannerOrder = {
  id: number;
  partNumber: string;
  dieId: string | null;
  quantity: number;
  urgency: Urgency;
  /** "2026-11-12": when the pieces are needed. */
  dueDate: string | null;
  machine: string | null;
  /** Not before this day. */
  startOn: string | null;
  /** …and not before this hour of that day, "07:00" (null = 00:00). */
  startTime: string | null;
  seq: number;
  note: string | null;
  /** Orders created together by splitting one among machines share it (id of the first). */
  splitGroup: number | null;
  /** ERP shop order ("4243956-1") of an order imported from the Molding Schedule report. */
  shopOrder: string | null;
};

/** A mold's default figures (any machine). */
export type MoldRate = {
  dieId: string;
  partNumbers: string[];
  cavities: number | null;
  shotsPerHour: number | null;
  source: RateSource;
  note: string | null;
};

/** A mold's figures measured on one machine. */
export type MachineRate = {
  dieId: string;
  machine: string;
  cavities: number;
  shotsPerHour: number;
  source: Exclude<RateSource, "excel">;
};

export type Rate = {
  piecesPerHour: number;
  cavities: number;
  shotsPerHour: number;
  source: RateSource;
  /** true = measured on this machine; false = the mold's default. */
  onMachine: boolean;
};

export type RateTables = {
  molds: Map<string, MoldRate>;
  /** key: `${dieId}|${machine}` */
  machineRates: Map<string, MachineRate>;
};

export function rateTables(molds: MoldRate[], machineRates: MachineRate[]): RateTables {
  return {
    molds: new Map(molds.map((m) => [m.dieId, m])),
    machineRates: new Map(machineRates.map((r) => [`${r.dieId}|${r.machine}`, r])),
  };
}

/** The rate of a mold on a machine, or why there is none. */
export function rateFor(
  dieId: string | null,
  machine: string | null,
  t: RateTables,
): Rate | { missing: string } {
  if (!dieId) return { missing: "Falta elegir el molde" };
  const own = machine ? t.machineRates.get(`${dieId}|${machine}`) : undefined;
  if (own)
    return {
      piecesPerHour: own.shotsPerHour * own.cavities,
      cavities: own.cavities,
      shotsPerHour: own.shotsPerHour,
      source: own.source,
      onMachine: true,
    };
  const m = t.molds.get(dieId);
  if (!m) return { missing: `El molde ${dieId} no está en la tabla de moldes` };
  if (!m.cavities) return { missing: `El molde ${dieId} no tiene cavidades` };
  if (!m.shotsPerHour) return { missing: `El molde ${dieId} no tiene tiros por hora` };
  return {
    piecesPerHour: m.shotsPerHour * m.cavities,
    cavities: m.cavities,
    shotsPerHour: m.shotsPerHour,
    source: m.source,
    onMachine: false,
  };
}

export type Planned = {
  order: PlannerOrder;
  rate: Rate | null;
  /** Wall-clock ms (see calendar.ts); null when it cannot be computed. */
  start: number | null;
  end: number | null;
  /** Machine hours the quantity takes. */
  hours: number | null;
  /** Why there are no dates. */
  problem: string | null;
  /** Ends after its due date. */
  late: boolean;
};

/** Order in which a machine runs its orders: by start day, then by position. */
export function runOrder(a: PlannerOrder, b: PlannerOrder): number {
  return (
    (a.startOn ?? "").localeCompare(b.startOn ?? "") ||
    (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
    a.seq - b.seq ||
    a.id - b.id
  );
}

/**
 * Dates of the orders of ONE machine. An order without a rate blocks the ones after it (their
 * start depends on how long it takes, which is unknown).
 */
export function planMachine(
  machine: string,
  orders: PlannerOrder[],
  t: RateTables,
  today: string,
): Planned[] {
  let cursor: number | null = null;
  let blocked = false;
  return [...orders].sort(runOrder).map((order) => {
    const rate = rateFor(order.dieId, machine, t);
    if ("missing" in rate) {
      blocked = true;
      return {
        order,
        rate: null,
        start: null,
        end: null,
        hours: null,
        problem: rate.missing,
        late: false,
      };
    }
    const hours = order.quantity / rate.piecesPerHour;
    if (blocked)
      return {
        order,
        rate,
        start: null,
        end: null,
        hours,
        problem: "Va después de una orden sin rate: no se puede calcular cuándo empieza",
        late: false,
      };
    const anchor = dayStart(order.startOn ?? today) + minutesOf(order.startTime) * 60_000;
    const start = nextWorking(Math.max(anchor, cursor ?? anchor));
    const end = addWorkingHours(start, hours);
    cursor = end;
    return { order, rate, start, end, hours, problem: null, late: isLate(end, order.dueDate) };
  });
}

/** "07:30" → 450 (null or invalid → 0). */
export function minutesOf(time: string | null): number {
  const m = /^(\d{2}):(\d{2})$/.exec(time ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** Ends after the end of its due day. */
export function isLate(end: number, dueDate: string | null): boolean {
  return dueDate !== null && end > dayStart(dueDate) + DAY_MS;
}

/** Every assigned order planned, by machine. */
export function planAll(
  orders: PlannerOrder[],
  t: RateTables,
  today: string,
): Map<string, Planned[]> {
  const byMachine = new Map<string, PlannerOrder[]>();
  for (const o of orders)
    if (o.machine) byMachine.set(o.machine, [...(byMachine.get(o.machine) ?? []), o]);
  return new Map([...byMachine].map(([m, os]) => [m, planMachine(m, os, t, today)]));
}

/** When the order would end if it went LAST on `machine` (the estimate shown while typing it). */
export function estimateAtEnd(
  draft: Omit<PlannerOrder, "id" | "seq" | "machine" | "splitGroup" | "shopOrder">,
  machine: string,
  queue: PlannerOrder[],
  t: RateTables,
  today: string,
): Planned {
  // after every order of the machine: its start is at least the latest one of the queue
  const key = (o: { startOn: string | null; startTime: string | null }) =>
    `${o.startOn ?? today} ${o.startTime ?? "00:00"}`;
  const latest = queue.reduce((k, o) => (key(o) > k ? key(o) : k), key(draft));
  const [startOn, startTime] = latest.split(" ");
  const order: PlannerOrder = {
    ...draft,
    id: 0,
    machine,
    seq: Number.MAX_SAFE_INTEGER,
    startOn,
    startTime,
    splitGroup: null,
    shopOrder: null,
  };
  return planMachine(machine, [...queue, order], t, today).at(-1)!;
}

const RANK: Record<Urgency, number> = { alta: 0, media: 1, baja: 2 };

export type Arrangement = {
  id: number;
  machine: string | null;
  startOn: string | null;
  startTime: string | null;
  seq: number;
};

/**
 * "Programación recomendada": on every machine, the most urgent orders first, then the earliest
 * due date, then the order they had; all run back to back from today at `fromTime` (the current
 * hour). Orders without a machine stay where they are (choosing the machine is the planner's call).
 */
export function recommend(
  orders: PlannerOrder[],
  t: RateTables,
  today: string,
  fromTime: string | null = null,
): Arrangement[] {
  const plans = planAll(orders, t, today);
  const out: Arrangement[] = [];
  for (const [machine, planned] of plans) {
    const sorted = planned
      .map((p, i) => ({ o: p.order, i }))
      .sort(
        (a, b) =>
          RANK[a.o.urgency] - RANK[b.o.urgency] ||
          (a.o.dueDate ?? "9999").localeCompare(b.o.dueDate ?? "9999") ||
          a.i - b.i,
      );
    sorted.forEach(({ o }, seq) =>
      out.push({ id: o.id, machine, startOn: today, startTime: fromTime, seq }),
    );
  }
  return out;
}

/** The machine's most pressing order, to put the most urgent machines first. */
export function machinePressure(planned: Planned[]): [number, number, string] {
  const rank = Math.min(3, ...planned.map((p) => RANK[p.order.urgency]));
  const late = planned.filter((p) => p.late).length;
  const due = planned.map((p) => p.order.dueDate ?? "9999").sort()[0] ?? "9999";
  return [rank, -late, due];
}

export function comparePressure(a: [number, number, string], b: [number, number, string]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]);
}

/** "C1832515300XXP" ↔ "C183251530012P": the Excel writes families with X wildcards. */
export function partMatches(pattern: string, part: string): "exact" | "wildcard" | null {
  const n = (s: string) => s.toUpperCase().replace(/[\s-]/g, "");
  const a = n(pattern);
  const b = n(part);
  if (a === b) return "exact";
  if (!a.includes("XX") || a.length !== b.length) return null;
  return [...a].every((c, i) => c === b[i] || c === "X") ? "wildcard" : null;
}

/** Molds that make `part`: exact matches first, then the X-wildcard families. */
export function moldsForPart(
  part: string,
  molds: MoldRate[],
): { mold: MoldRate; by: "exact" | "wildcard" }[] {
  if (!part.trim()) return [];
  const hits = molds.flatMap((mold) => {
    const by = mold.partNumbers
      .map((p) => partMatches(p, part))
      .reduce<"exact" | "wildcard" | null>(
        (best, x) => (best === "exact" ? best : (x ?? best)),
        null,
      );
    return by ? [{ mold, by }] : [];
  });
  return hits.sort((a, b) =>
    a.by === b.by ? a.mold.dieId.localeCompare(b.mold.dieId) : a.by === "exact" ? -1 : 1,
  );
}

export type SplitOption = {
  machine: string;
  /** null = no rate for this mold on this machine (it gets nothing). */
  piecesPerHour: number | null;
  /** When the machine is free for this order (after its queue); null = unknown. */
  freeAt: number | null;
};

/**
 * Splits `quantity` among machines so they all FINISH AT THE SAME TIME: a faster machine, or one
 * free sooner, gets more pieces (plant request, 2026-11-09: 100 000 pieces on DCM 1 at 150 pz/h and
 * DCM 3, 4 at 50 pz/h → 60 000 / 20 000 / 20 000). A machine busy until after that common end gets
 * 0. Machines without a rate or a known free time get 0. Whole pieces; the total is kept exactly.
 */
export function recommendSplit(
  quantity: number,
  options: SplitOption[],
): { machine: string; quantity: number }[] {
  const usable = options
    .filter((o) => o.piecesPerHour && o.piecesPerHour > 0 && o.freeAt !== null)
    .map((o) => ({ ...o, rate: o.piecesPerHour!, free: o.freeAt! }));
  const result = new Map(options.map((o) => [o.machine, 0]));
  if (usable.length && quantity > 0) {
    const ref = Math.min(...usable.map((o) => o.free));
    // hours from the first free machine until each machine is free
    const ready = usable
      .map((o) => ({ ...o, wait: workingHoursBetween(ref, o.free) }))
      .sort((a, b) => a.wait - b.wait);
    // water filling: the common end T with Σ rate × (T − wait) = quantity over the machines used
    let active = 0;
    let rateSum = 0;
    let weighted = 0;
    let end = 0;
    while (active < ready.length) {
      rateSum += ready[active].rate;
      weighted += ready[active].rate * ready[active].wait;
      active++;
      end = (quantity + weighted) / rateSum;
      if (active === ready.length || end <= ready[active].wait) break;
    }
    const exact = ready
      .slice(0, active)
      .map((o) => ({ machine: o.machine, q: o.rate * (end - o.wait) }));
    const whole = exact.map((e) => ({ ...e, n: Math.floor(e.q) }));
    let left = quantity - whole.reduce((s, e) => s + e.n, 0);
    // the pieces lost to rounding go to the largest remainders
    for (const e of [...whole].sort((a, b) => b.q - b.n - (a.q - a.n))) {
      if (left <= 0) break;
      e.n++;
      left--;
    }
    for (const e of whole) result.set(e.machine, e.n);
  }
  return options.map((o) => ({ machine: o.machine, quantity: result.get(o.machine)! }));
}
