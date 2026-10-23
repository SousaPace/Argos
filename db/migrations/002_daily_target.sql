-- Daily target, as defined by the plant (2026-10-23): Σ standard shots/h × 24 of the machines
-- that run that production day. Symphony only knows each machine's CURRENT standard (its reports
-- show today's value for any past date), so it is saved here day by day from now on; days before
-- this table existed have no target.
create table machine_day_standard (
  production_day     date        not null,  -- 6:00 → 6:00
  ser                text        not null,
  name               text        not null,
  standard_per_hour  numeric     not null,  -- last non-zero standard seen that day (0 = none)
  ran                boolean     not null,  -- at least one shot that production day
  shots              integer     not null,  -- shots that production day, so far
  updated_at         timestamptz not null default now(),
  primary key (production_day, ser)
);
