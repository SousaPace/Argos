-- Boxes in the finished goods warehouse (racks A/B … M), captured BY HAND on /almacen (2026-11-04).
-- Atlas has no real loads yet, so IRL keeps this list in its own database; it can move to Atlas
-- later. One row = one physical box. A rack is a whole row of the plan ("A/B"), side = one letter.
create table warehouse_box (
  id               bigserial   primary key,
  kind             text        not null check (kind in ('WIP', 'FG')),
  part_number      text        not null,
  -- WIP only: the step of the part's Atlas route where it stopped (process code + sequence)
  wip_step_code    text,
  wip_step_seq     integer,
  rack             text        not null,
  side             text        not null,
  added_on         date        not null, -- when the box was put in the rack
  shop_order       text        not null,
  shop_order_date  date        not null, -- when the shop order was issued
  created_at       timestamptz not null default now(),
  -- a wrong capture is marked removed, never deleted, so the list stays traceable
  removed_at       timestamptz,
  removed_reason   text,
  check ((kind = 'WIP') = (wip_step_code is not null))
);
create index warehouse_box_rack on warehouse_box (rack, side) where removed_at is null;
