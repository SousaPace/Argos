/**
 * Planner tables in Argos's own database (db/migrations/008_planner.sql). No "server-only": the
 * import script uses it too.
 */
import type { Pool } from "pg";
import type {
  Arrangement,
  MachineRate,
  MoldRate,
  PlannerOrder,
  RateSource,
  Urgency,
} from "./schedule";
import type { DieInterval, ShotHour } from "./runs";

const num = (v: string | number | null) => (v === null ? null : Number(v));

export async function listMolds(db: Pool): Promise<MoldRate[]> {
  const { rows } = await db.query(
    `select die_id, part_numbers, cavities, shots_per_hour, source, note
       from planner_mold order by die_id`,
  );
  return rows.map((r) => ({
    dieId: r.die_id,
    partNumbers: r.part_numbers,
    cavities: r.cavities,
    shotsPerHour: num(r.shots_per_hour),
    source: r.source as RateSource,
    note: r.note,
  }));
}

export async function listMachineRates(db: Pool): Promise<MachineRate[]> {
  const { rows } = await db.query(
    `select die_id, machine, cavities, shots_per_hour, source
       from planner_machine_rate order by die_id, machine`,
  );
  return rows.map((r) => ({
    dieId: r.die_id,
    machine: r.machine,
    cavities: r.cavities,
    shotsPerHour: Number(r.shots_per_hour),
    source: r.source,
  }));
}

/**
 * Saves molds read from a source. A row edited by hand ('manual') is never overwritten; part
 * numbers are merged.
 */
export async function upsertMolds(db: Pool, molds: MoldRate[]): Promise<number> {
  let changed = 0;
  for (const m of molds) {
    const { rowCount } = await db.query(
      `insert into planner_mold (die_id, part_numbers, cavities, shots_per_hour, source, note)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (die_id) do update set
         part_numbers = (select array(select distinct unnest(planner_mold.part_numbers || excluded.part_numbers) order by 1)),
         cavities = excluded.cavities, shots_per_hour = excluded.shots_per_hour,
         source = excluded.source, note = excluded.note, updated_at = now()
       where planner_mold.source <> 'manual'
         and (planner_mold.source = excluded.source or planner_mold.cavities is null
              or planner_mold.shots_per_hour is null)`,
      [m.dieId, m.partNumbers, m.cavities, m.shotsPerHour, m.source, m.note],
    );
    changed += rowCount ?? 0;
  }
  return changed;
}

/** Saves a mold's figures on a machine; a 'manual' one is only replaced by another manual one. */
export async function upsertMachineRate(db: Pool, r: MachineRate): Promise<boolean> {
  const { rowCount } = await db.query(
    `insert into planner_machine_rate (die_id, machine, cavities, shots_per_hour, source)
     values ($1, $2, $3, $4, $5)
     on conflict (die_id, machine) do update set
       cavities = excluded.cavities, shots_per_hour = excluded.shots_per_hour,
       source = excluded.source, updated_at = now()
     where planner_machine_rate.source <> 'manual' or excluded.source = 'manual'`,
    [r.dieId, r.machine, r.cavities, r.shotsPerHour, r.source],
  );
  return (rowCount ?? 0) > 0;
}

export async function deleteMachineRate(db: Pool, dieId: string, machine: string) {
  await db.query("delete from planner_machine_rate where die_id = $1 and machine = $2", [
    dieId,
    machine,
  ]);
}

/** A mold corrected by hand on /planeador. */
export async function saveManualMold(
  db: Pool,
  m: { dieId: string; partNumbers: string[]; cavities: number | null; shotsPerHour: number | null },
) {
  await db.query(
    `insert into planner_mold (die_id, part_numbers, cavities, shots_per_hour, source, note)
     values ($1, $2, $3, $4, 'manual', null)
     on conflict (die_id) do update set
       part_numbers = excluded.part_numbers, cavities = excluded.cavities,
       shots_per_hour = excluded.shots_per_hour, source = 'manual', note = null, updated_at = now()`,
    [m.dieId, m.partNumbers, m.cavities, m.shotsPerHour],
  );
}

const ORDER_COLUMNS = `id, part_number, die_id, quantity, urgency, due_date::text, machine,
  start_on::text, start_time, seq, note, split_group, shop_order`;

function toOrder(r: Record<string, unknown>): PlannerOrder {
  return {
    id: Number(r.id),
    partNumber: r.part_number as string,
    dieId: r.die_id as string | null,
    quantity: Number(r.quantity),
    urgency: r.urgency as Urgency,
    dueDate: r.due_date as string | null,
    machine: r.machine as string | null,
    startOn: r.start_on as string | null,
    startTime: r.start_time as string | null,
    seq: Number(r.seq),
    note: r.note as string | null,
    splitGroup: r.split_group === null ? null : Number(r.split_group),
    shopOrder: r.shop_order as string | null,
  };
}

/** Orders still in the plan (removed ones are left out). */
export async function listOrders(db: Pool): Promise<PlannerOrder[]> {
  const { rows } = await db.query(
    `select ${ORDER_COLUMNS} from planner_order where removed_at is null order by id`,
  );
  return rows.map(toOrder);
}

export type OrderValue = Omit<PlannerOrder, "id" | "seq" | "splitGroup" | "shopOrder"> & {
  shopOrder?: string | null;
};

/**
 * Adds orders in one transaction. Several = one order split among machines: they get the first
 * one's id as split_group.
 */
export async function addOrders(db: Pool, orders: OrderValue[]): Promise<number[]> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const ids: number[] = [];
    for (const o of orders) {
      const { rows } = await client.query<{ id: string }>(
        `insert into planner_order
           (part_number, die_id, quantity, urgency, due_date, machine, start_on, seq, note, split_group,
            shop_order, start_time)
         values ($1, $2, $3, $4, $5, $6, $7,
           -- last among the orders that start the same day on that machine
           coalesce((select max(seq) + 1 from planner_order
                      where removed_at is null and machine = $6 and start_on = $7), 0),
           $8, $9, $10, $11)
         returning id`,
        [
          o.partNumber,
          o.dieId,
          o.quantity,
          o.urgency,
          o.dueDate,
          o.machine,
          o.startOn,
          o.note,
          ids[0] ?? null,
          o.shopOrder ?? null,
          o.startTime,
        ],
      );
      ids.push(Number(rows[0].id));
    }
    if (ids.length > 1)
      await client.query("update planner_order set split_group = $1 where id = $1", [ids[0]]);
    await client.query("commit");
    return ids;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

export async function updateOrder(db: Pool, id: number, o: OrderValue): Promise<boolean> {
  const { rowCount } = await db.query(
    `update planner_order set part_number = $2, die_id = $3, quantity = $4, urgency = $5,
       due_date = $6, machine = $7, start_on = $8, note = $9, start_time = $10, updated_at = now()
     where id = $1 and removed_at is null`,
    [
      id,
      o.partNumber,
      o.dieId,
      o.quantity,
      o.urgency,
      o.dueDate,
      o.machine,
      o.startOn,
      o.note,
      o.startTime,
    ],
  );
  return (rowCount ?? 0) > 0;
}

/** Moves orders (drag and drop, recommended plan, undo) in one transaction. */
export async function arrangeOrders(db: Pool, moves: Arrangement[]) {
  const client = await db.connect();
  try {
    await client.query("begin");
    for (const m of moves)
      await client.query(
        `update planner_order set machine = $2, start_on = $3, start_time = $5, seq = $4,
           updated_at = now() where id = $1 and removed_at is null`,
        [m.id, m.machine, m.startOn, m.seq, m.startTime],
      );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

export async function removeOrder(db: Pool, id: number, reason: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `update planner_order set removed_at = now(), removed_reason = $2
      where id = $1 and removed_at is null`,
    [id, reason],
  );
  return (rowCount ?? 0) > 0;
}

/** Shop orders already in the plan (to import the ERP report again without duplicates). */
export async function plannedShopOrders(db: Pool): Promise<Set<string>> {
  const { rows } = await db.query<{ shop_order: string }>(
    "select shop_order from planner_order where removed_at is null and shop_order is not null",
  );
  return new Set(rows.map((r) => r.shop_order));
}

/** Imported orders: each its own row (not a split). */
export async function addImported(db: Pool, orders: OrderValue[]): Promise<number> {
  for (const o of orders) await addOrders(db, [o]);
  return orders.length;
}

/** Plant wall-clock ms of a "2026-11-09T07:00:00" local timestamp text. */
const wall = (local: string) => Date.parse(`${local}Z`);

/**
 * Shots per hour and dies mounted between two plant days (inclusive start, exclusive end), keyed by
 * the planner's machine names. `serToMachine` maps the monitoring serial ("DCM51") to "DCM 51"; a
 * serial it does not know (the duplicate DA6005) is left out.
 */
export async function machineHistory(
  db: Pool,
  fromDay: string,
  toDay: string,
  timeZone: string,
  serToMachine: Map<string, string>,
): Promise<{ hours: ShotHour[]; intervals: DieInterval[] }> {
  const [hours, states] = await Promise.all([
    db.query<{ ser: string; local: string; shots: number; scrap: number | null }>(
      `select ser, to_char(hour_start at time zone $3, 'YYYY-MM-DD"T"HH24:MI:SS') as local,
              shots, scrap
         from machine_hour
        where hour_start >= ($1::date::timestamp at time zone $3)
          and hour_start < ($2::date::timestamp at time zone $3)
          and shots > 0`,
      [fromDay, toDay, timeZone],
    ),
    db.query<{
      ser: string;
      since: string;
      until: string;
      die_id: string | null;
      part: string | null;
    }>(
      `select ser,
              to_char(since at time zone $3, 'YYYY-MM-DD"T"HH24:MI:SS') as since,
              to_char(coalesce(until, since) at time zone $3, 'YYYY-MM-DD"T"HH24:MI:SS') as until,
              nullif(die_id, '') as die_id, nullif(part, '') as part
         from machine_state
        where coalesce(until, since) >= ($1::date::timestamp at time zone $3) - interval '1 day'
          and since < ($2::date::timestamp at time zone $3)`,
      [fromDay, toDay, timeZone],
    ),
  ]);
  return {
    hours: hours.rows.flatMap((r) => {
      const machine = serToMachine.get(r.ser);
      return machine
        ? [
            {
              machine,
              hour: wall(r.local),
              shots: Number(r.shots),
              scrap: r.scrap === null ? null : Number(r.scrap),
            },
          ]
        : [];
    }),
    intervals: states.rows.flatMap((r) => {
      const machine = serToMachine.get(r.ser);
      return machine
        ? [{ machine, since: wall(r.since), until: wall(r.until), dieId: r.die_id, part: r.part }]
        : [];
    }),
  };
}

/** The schedule saved right before the recommended one was applied (null = none to go back to). */
export type PlannerSnapshot = {
  id: number;
  label: string;
  /** ISO instant; `takenAtLabel` is it in plant time ("mar 17 nov, 12:49"), set by the page. */
  takenAt: string;
  takenAtLabel?: string;
  orders: number;
};

export async function latestSnapshot(db: Pool): Promise<PlannerSnapshot | null> {
  const { rows } = await db.query(
    `select id, label, taken_at, jsonb_array_length(moves) as n from planner_snapshot
      where restored_at is null order by id desc limit 1`,
  );
  const r = rows[0];
  return r
    ? { id: Number(r.id), label: r.label, takenAt: new Date(r.taken_at).toISOString(), orders: r.n }
    : null;
}

/** Saves the schedule as it is (before a recommended plan) and then applies `moves`. */
export async function arrangeWithSnapshot(
  db: Pool,
  moves: Arrangement[],
  snapshot: { label: string; moves: Arrangement[] },
) {
  await db.query("insert into planner_snapshot (label, moves) values ($1, $2)", [
    snapshot.label,
    JSON.stringify(snapshot.moves),
  ]);
  await arrangeOrders(db, moves);
}

/** Puts every order back where the snapshot had it (orders removed since are skipped). */
export async function restoreSnapshot(db: Pool, id: number): Promise<number | null> {
  const { rows } = await db.query(
    "select moves from planner_snapshot where id = $1 and restored_at is null",
    [id],
  );
  if (!rows[0]) return null;
  const moves = rows[0].moves as Arrangement[];
  await arrangeOrders(db, moves);
  await db.query("update planner_snapshot set restored_at = now() where id = $1", [id]);
  return moves.length;
}
