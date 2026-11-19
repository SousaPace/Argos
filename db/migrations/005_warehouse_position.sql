-- Each side of a rack row has 30 numbered positions (A1 … A30), per the plant (2026-11-04). Not
-- drawn on the plan: only recorded, and shown as side + number ("A12").
alter table warehouse_box add column position integer check (position between 1 and 30);
