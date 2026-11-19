-- Hours recovered after a collector outage from Symphony's per-shot history
-- (DetailMethods.asmx/GetSpcForTimeline, scripts/recover-hours.mts). That source has each shot's
-- time but no scrap or startup classification, so those stay NULL (unknown), never 0.
alter table machine_hour alter column scrap drop not null;
alter table machine_hour alter column startup drop not null;
-- 'live' = the live feed's hourly arrays (collector); 'disparos' = counted from per-shot history.
alter table machine_hour add column source text not null default 'live';
