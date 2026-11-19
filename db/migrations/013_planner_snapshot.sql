-- The schedule as it was right before "Programación recomendada" was applied (2026-11-17, plant
-- request: a button to go back to the previous schedule, which survives a reload). One row per
-- time it was applied; `moves` = where every order with a machine was (id, machine, startOn,
-- startTime, seq). Going back applies those moves and marks the row restored.
create table planner_snapshot (
  id           bigserial   primary key,
  label        text        not null,
  moves        jsonb       not null,
  taken_at     timestamptz not null default now(),
  restored_at  timestamptz
);
