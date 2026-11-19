-- Boxes can be edited on /almacen (2026-11-04): when a box was last changed.
alter table warehouse_box add column updated_at timestamptz;
