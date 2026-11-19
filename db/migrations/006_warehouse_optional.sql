-- Boxes may be captured with data still unknown (2026-11-04: e.g. WIP without the step, no shop
-- order date). Only kind, rack and side stay required; a box missing any other field is shown as
-- INCOMPLETE (derived from the empty fields, src/warehouse/racks.ts missingFields).
alter table warehouse_box alter column part_number drop not null;
alter table warehouse_box alter column added_on drop not null;
alter table warehouse_box alter column shop_order drop not null;
alter table warehouse_box alter column shop_order_date drop not null;
-- a step only makes sense on a WIP box, but a WIP box may not know it yet
alter table warehouse_box drop constraint warehouse_box_check;
alter table warehouse_box add constraint warehouse_box_step_only_wip
  check (kind = 'WIP' or (wip_step_code is null and wip_step_seq is null));
