-- Pieces in each box, typed on /almacen (2026-11-11). Optional like the other data: a box without
-- it is shown INCOMPLETE (src/warehouse/racks.ts missingFields).
alter table warehouse_box add column pieces integer check (pieces > 0);
