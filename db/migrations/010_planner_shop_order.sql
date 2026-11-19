-- Orders imported from the ERP's "Molding Schedule" report (Schedule By Date By Operation) keep
-- their shop order ("4243956-1"), so importing the report again does not duplicate them.
alter table planner_order add column shop_order text;
create index planner_order_shop_order on planner_order (shop_order) where removed_at is null;
