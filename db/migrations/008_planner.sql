-- Machine planner (/planeador, 2026-11-09). Rules given by the plant:
-- * rate = shots/h × cavities, from an editable table filled from the Excel "Db personal.xlsm"
--   (Sheet1) and from Symphony (the die mounted on each machine); every value keeps its source;
-- * any mold may go to any machine (no rate for that pair → warned, no date computed);
-- * 24 h Monday–Saturday at 100 % of the standard rate, Sunday does not produce;
-- * urgency only marks and alerts; "Programación recomendada" reorders on request.

-- Default figures of a mold, for any machine.
create table planner_mold (
  die_id          text        primary key,
  part_numbers    text[]      not null default '{}',
  cavities        integer     check (cavities > 0),
  shots_per_hour  numeric     check (shots_per_hour > 0),
  -- 'excel' | 'symphony' | 'manual': a 'manual' row is never overwritten by an import
  source          text        not null check (source in ('excel', 'symphony', 'manual')),
  -- why a figure is missing (e.g. the Excel has two different cavity counts)
  note            text,
  updated_at      timestamptz not null default now()
);

-- A mold's figures on one machine (the same die runs at different rates on different machines).
-- Wins over planner_mold for that machine.
create table planner_machine_rate (
  die_id          text        not null,
  machine         text        not null, -- "DCM 17"
  cavities        integer     not null check (cavities > 0),
  shots_per_hour  numeric     not null check (shots_per_hour > 0),
  source          text        not null check (source in ('symphony', 'manual')),
  updated_at      timestamptz not null default now(),
  primary key (die_id, machine)
);

-- What has to be made. Runs on its machine after the orders before it, never before `start_on`.
create table planner_order (
  id              bigserial   primary key,
  part_number     text        not null,
  die_id          text,                  -- null = mold not chosen yet: no rate, no dates
  quantity        integer     not null check (quantity > 0),
  urgency         text        not null check (urgency in ('alta', 'media', 'baja')),
  due_date        date,                  -- when the pieces are needed
  machine         text,                  -- null = not assigned to a machine yet
  start_on        date,                  -- not before this day (the day it was dropped on)
  seq             integer     not null default 0, -- order among the ones starting the same day
  note            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz,
  -- a wrong order is marked removed, never deleted, so the plan stays traceable
  removed_at      timestamptz,
  removed_reason  text
);
create index planner_order_machine on planner_order (machine) where removed_at is null;
