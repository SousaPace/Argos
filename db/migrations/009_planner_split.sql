-- One order split among several machines (2026-11-09): each machine gets its own planner_order
-- row; split_group = id of the first row of the split, so the parts stay linked.
alter table planner_order add column split_group bigint;
