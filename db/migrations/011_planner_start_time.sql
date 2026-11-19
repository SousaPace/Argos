-- The hour an order is planned to start on its start day (2026-11-09, plant request): "07:00".
-- null = 00:00 of that day.
alter table planner_order add column start_time text check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
