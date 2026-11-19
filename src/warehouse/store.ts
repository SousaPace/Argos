import "server-only";
import type { Pool } from "pg";
import type { WarehouseBox } from "./racks";
import type { BoxValue } from "./validate";

/** Boxes in the warehouse now (removed captures are left out), newest first. */
export async function listBoxes(db: Pool): Promise<WarehouseBox[]> {
  const { rows } = await db.query(
    `select id, kind, part_number, wip_step_code, wip_step_seq, rack, side, position, pieces,
            added_on::text, shop_order, shop_order_date::text
       from warehouse_box where removed_at is null order by created_at desc, id desc`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind,
    partNumber: r.part_number,
    wipStepCode: r.wip_step_code,
    wipStepSeq: r.wip_step_seq,
    rack: r.rack,
    side: r.side,
    position: r.position,
    pieces: r.pieces,
    addedOn: r.added_on,
    shopOrder: r.shop_order,
    shopOrderDate: r.shop_order_date,
  }));
}

/** Saves `copies` identical boxes; returns their ids. */
export async function addBoxes(db: Pool, v: BoxValue): Promise<number[]> {
  const { rows } = await db.query<{ id: string }>(
    `insert into warehouse_box
       (kind, part_number, wip_step_code, wip_step_seq, rack, side, position, added_on,
        shop_order, shop_order_date, pieces)
     select $1, $2, $3, $4, $5, $6, $11, $7, $8, $9, $12 from generate_series(1, $10)
     returning id`,
    [
      v.kind,
      v.partNumber,
      v.wipStepCode,
      v.wipStepSeq,
      v.rack,
      v.side,
      v.addedOn,
      v.shopOrder,
      v.shopOrderDate,
      v.copies,
      v.position,
      v.pieces,
    ],
  );
  return rows.map((r) => Number(r.id));
}

/** Boxes in the warehouse now at one rack / side / position. */
export async function boxesAt(
  db: Pool,
  rack: string,
  side: string,
  position: number,
  /** A box being edited does not count against its own position. */
  exceptId = 0,
): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    `select count(*)::int as n from warehouse_box
      where removed_at is null and rack = $1 and side = $2 and position = $3 and id <> $4`,
    [rack, side, position, exceptId],
  );
  return rows[0].n;
}

/** Corrects a box in the warehouse (copies ignored). false = no such box in the list. */
export async function updateBox(db: Pool, id: number, v: BoxValue): Promise<boolean> {
  const r = await db.query(
    `update warehouse_box
        set kind = $2, part_number = $3, wip_step_code = $4, wip_step_seq = $5, rack = $6,
            side = $7, position = $8, added_on = $9, shop_order = $10, shop_order_date = $11,
            pieces = $12, updated_at = now()
      where id = $1 and removed_at is null`,
    [
      id,
      v.kind,
      v.partNumber,
      v.wipStepCode,
      v.wipStepSeq,
      v.rack,
      v.side,
      v.position,
      v.addedOn,
      v.shopOrder,
      v.shopOrderDate,
      v.pieces,
    ],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Marks a wrong capture as removed (kept for traceability). false = no such box in the list. */
export async function removeBox(db: Pool, id: number, reason: string): Promise<boolean> {
  const r = await db.query(
    `update warehouse_box set removed_at = now(), removed_reason = $2
      where id = $1 and removed_at is null`,
    [id, reason],
  );
  return (r.rowCount ?? 0) > 0;
}
