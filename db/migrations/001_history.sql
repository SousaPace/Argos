-- History of the die cast monitoring service (Symphony), kept by IRL Tracking in ITS OWN database
-- (never Atlas). Every table stores what the source says, as it says it: no shift rules applied
-- here, so the shift definition can be decided later without losing data.

-- Shots per machine per clock hour, from the live feed's 24 h arrays (re-written every few
-- minutes, so a collector outage under 24 h fills itself in). hour_start is the plant-local hour.
create table machine_hour (
  ser         text        not null,
  hour_start  timestamptz not null,
  name        text        not null,
  shots       integer     not null,
  scrap       integer     not null,
  startup     integer     not null,
  updated_at  timestamptz not null default now(),
  primary key (ser, hour_start)
);
create index machine_hour_hour on machine_hour (hour_start);

-- Shots per machine per calendar day (00:00–24:00 plant time), from the feed's 10-day array.
-- The feed sends no per-machine daily scrap (all zeros), so there is no scrap column here.
create table machine_day (
  ser         text        not null,
  day         date        not null,
  name        text        not null,
  shots       integer     not null,
  updated_at  timestamptz not null default now(),
  primary key (ser, day)
);

-- Plant totals per calendar day, from the feed's 10-day arrays.
create table plant_day (
  day         date        primary key,
  shots       integer     not null,
  scrap       integer     not null,
  startup     integer     not null,
  updated_at  timestamptz not null default now()
);

-- What each machine was doing, as intervals: a new row whenever status, mode, die or part
-- changes (or after a gap in collection); otherwise `until` is extended. Sampled every minute.
create table machine_state (
  id          bigserial   primary key,
  ser         text        not null,
  name        text        not null,
  since       timestamptz not null,
  until       timestamptz not null,
  status      smallint    not null,
  mode        smallint    not null,
  die_id      text,
  part        text,
  part_name   text
);
create index machine_state_ser_since on machine_state (ser, since desc);

-- Symphony's Stoppage Report: per production day (its own 6:00 → 6:00 window) and per its own
-- shifts 1–3. Available back to at least 2024; loaded by the backfill and kept current by the
-- collector. Only machines that appear in the report get rows.
create table report_shift (
  production_day  date        not null,
  ser             text        not null,
  name            text        not null,
  shift           smallint    not null check (shift between 1 and 3),
  first_shot      timestamptz,
  last_shot       timestamptz,
  shots           integer     not null,
  stops           integer     not null,
  longest_stop_s  integer     not null,
  stop_time_s     integer     not null,
  primary key (production_day, ser, shift)
);

-- Which production days were fetched from the report (also days with no machines in it), so the
-- backfill can resume and skip them.
create table report_day (
  production_day  date        primary key,
  window_start    timestamptz not null,
  machines        integer     not null,
  fetched_at      timestamptz not null default now()
);

-- Health of the collector's jobs, for the screen to show "last saved at…".
create table collector_status (
  job             text        primary key,
  last_ok         timestamptz,
  last_error      text,
  last_error_at   timestamptz
);
