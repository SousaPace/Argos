import "server-only";
import { historyDb, PLANT_TIME_ZONE } from "./db";

/**
 * Reads of the saved history for the statistics screen and the export. Everything is per
 * PRODUCTION DAY (6:00 → 6:00, the Stoppage Report's window), so closed days (from the report) and
 * the day in progress (from the hourly readings) add up the same way.
 */
const DAY_START_HOURS = 6;

export type Range = { from: string; to: string };

export type ClosedDay = {
  day: string;
  shots: number;
  stops: number;
  stopS: number;
  machines: number;
};

const num = (v: unknown) => Number(v ?? 0);

/**
 * Production days the report has, with production. Missing days are NOT returned as zero: they are
 * unknown. Days the report came back EMPTY (no machine) are left out too until the plant confirms
 * what they were (shutdown vs report failure): see unconfirmedReportDays (audit 2026-10-29).
 */
export async function closedDays({ from, to }: Range): Promise<ClosedDay[]> {
  const { rows } = await historyDb().query(
    `select d.production_day::text as day,
            coalesce(sum(s.shots), 0) as shots, coalesce(sum(s.stops), 0) as stops,
            coalesce(sum(s.stop_time_s), 0) as stop_s,
            count(distinct s.ser) filter (where s.shots > 0) as machines
       from report_day d left join report_shift s using (production_day)
      where d.production_day between $1 and $2 and d.machines > 0
      group by d.production_day order by d.production_day`,
    [from, to],
  );
  return rows.map((r) => ({
    day: r.day,
    shots: num(r.shots),
    stops: num(r.stops),
    stopS: num(r.stop_s),
    machines: num(r.machines),
  }));
}

export type ShiftTotal = {
  shift: number;
  days: number;
  shots: number;
  stops: number;
  stopS: number;
};

/** Totals per Symphony report shift (1 = 6:00–14:30, 2 = 14:30–22:30, 3 = 22:30–6:00). */
export async function shiftTotals({ from, to }: Range): Promise<ShiftTotal[]> {
  const { rows } = await historyDb().query(
    `select shift, count(distinct production_day) as days, sum(shots) as shots,
            sum(stops) as stops, sum(stop_time_s) as stop_s
       from report_shift where production_day between $1 and $2
      group by shift order by shift`,
    [from, to],
  );
  return rows.map((r) => ({
    shift: num(r.shift),
    days: num(r.days),
    shots: num(r.shots),
    stops: num(r.stops),
    stopS: num(r.stop_s),
  }));
}

export type MachineTotal = {
  ser: string;
  name: string;
  shots: number;
  activeDays: number;
  stops: number;
  stopS: number;
};

export async function machineTotals({ from, to }: Range): Promise<MachineTotal[]> {
  const { rows } = await historyDb().query(
    `select ser, max(name) as name, sum(shots) as shots,
            count(distinct production_day) filter (where shots > 0) as active_days,
            sum(stops) as stops, sum(stop_time_s) as stop_s
       from report_shift where production_day between $1 and $2
      group by ser order by sum(shots) desc`,
    [from, to],
  );
  return rows.map((r) => ({
    ser: r.ser,
    name: r.name,
    shots: num(r.shots),
    activeDays: num(r.active_days),
    stops: num(r.stops),
    stopS: num(r.stop_s),
  }));
}

/**
 * Per machine: average shots per production day over the last `recent` days vs the `baseline`
 * days before them (days counted from the report's calendar, so a machine's idle days count as 0;
 * days the whole report came back empty are left out, as in closedDays).
 */
export async function machineRecentVsBaseline(to: string, recent = 7, baseline = 56) {
  const { rows } = await historyDb().query(
    `with days as (
       select production_day,
              production_day > $1::date - $2::int as is_recent
         from report_day
        where production_day > $1::date - ($2::int + $3::int) and production_day <= $1::date
          and machines > 0),
     counts as (select count(*) filter (where is_recent) as n_recent,
                       count(*) filter (where not is_recent) as n_base from days)
     select s.ser, max(s.name) as name,
            coalesce(sum(s.shots) filter (where d.is_recent), 0)::numeric
              / nullif(max(c.n_recent), 0) as recent_avg,
            coalesce(sum(s.shots) filter (where not d.is_recent), 0)::numeric
              / nullif(max(c.n_base), 0) as base_avg
       from report_shift s join days d using (production_day) cross join counts c
      group by s.ser`,
    [to, recent, baseline],
  );
  return rows.map((r) => ({
    ser: r.ser as string,
    name: r.name as string,
    recentAvg: num(r.recent_avg),
    baselineAvg: num(r.base_avg),
  }));
}

/** Days in [from, to] the report came back empty: not zero until the plant confirms them. */
export async function unconfirmedReportDays({ from, to }: Range): Promise<string[]> {
  const { rows } = await historyDb().query(
    `select production_day::text as day from report_day
      where production_day between $1 and $2 and machines = 0 order by 1`,
    [from, to],
  );
  return rows.map((r) => r.day as string);
}

/** First production day with data in the report, and the last day saved. */
export async function reportCoverage(): Promise<{ first: string | null; last: string | null }> {
  const { rows } = await historyDb().query(
    `select (select min(production_day) from report_day where machines > 0)::text as first,
            (select max(production_day) from report_day)::text as last`,
  );
  return { first: rows[0]?.first ?? null, last: rows[0]?.last ?? null };
}

export type OpenDay = {
  day: string;
  /** Hours of the production day elapsed so far (0–24). */
  hoursElapsed: number;
  shots: number;
  /** Shots of the last complete hours, oldest first (for the pace). */
  recentHours: number[];
  /** Readings saved for this day (hours with data); low = the collector was not running. */
  hoursWithData: number;
};

/**
 * Production days not in the report yet (the one in progress, and the previous one until the
 * report closes it), summed from the hourly readings the collector saves.
 */
export async function openDayTotals(afterDay: string, now = new Date()): Promise<OpenDay[]> {
  const tz = PLANT_TIME_ZONE;
  const db = historyDb();
  const { rows: days } = await db.query(
    `with cur as (
       select (($1::timestamptz at time zone $2) - make_interval(hours => $3))::date as day)
     select g::date::text as day,
            ((g::date + make_interval(hours => $3)) at time zone $2) as start
       from cur, generate_series($4::date + 1, cur.day, interval '1 day') g order by 1`,
    [now, tz, DAY_START_HOURS, afterDay],
  );
  const out: OpenDay[] = [];
  for (const d of days) {
    const start = new Date(d.start);
    const { rows: hours } = await db.query(
      `select hour_start, sum(shots) as shots from machine_hour
        where hour_start >= $1 and hour_start < $1::timestamptz + interval '24 hours'
        group by hour_start order by hour_start`,
      [start],
    );
    const currentHour = new Date(now);
    currentHour.setUTCMinutes(0, 0, 0);
    const complete = hours.filter((h) => new Date(h.hour_start) < currentHour);
    out.push({
      day: d.day,
      hoursElapsed: Math.min(24, Math.max(0, (now.getTime() - start.getTime()) / 3_600_000)),
      shots: hours.reduce((a, h) => a + num(h.shots), 0),
      recentHours: complete.slice(-3).map((h) => num(h.shots)),
      hoursWithData: hours.length,
    });
  }
  return out;
}

export type CollectorHealth = { job: string; lastOk: Date | null; lastError: string | null };

export async function collectorHealth(): Promise<CollectorHealth[]> {
  const { rows } = await historyDb().query(
    "select job, last_ok, last_error, last_error_at from collector_status order by job",
  );
  return rows.map((r) => ({
    job: r.job,
    lastOk: r.last_ok,
    // an error older than the last success is history, not the current state
    lastError: r.last_error_at && (!r.last_ok || r.last_error_at > r.last_ok) ? r.last_error : null,
  }));
}

// ───────────── raw rows for the export ─────────────

/** Production days [$1 6:00, $2 + 1 day 6:00) as instants ($3 = plant time zone). */
const WINDOW_START = `($1::date + make_interval(hours => ${DAY_START_HOURS})) at time zone $3`;
const WINDOW_END = `($2::date + 1 + make_interval(hours => ${DAY_START_HOURS})) at time zone $3`;

export async function reportShiftRows({ from, to }: Range) {
  const { rows } = await historyDb().query(
    `select production_day::text as day, ser, name, shift,
            to_char(first_shot at time zone $3, 'YYYY-MM-DD HH24:MI:SS') as first_shot,
            to_char(last_shot at time zone $3, 'YYYY-MM-DD HH24:MI:SS') as last_shot,
            shots, stops, longest_stop_s, stop_time_s
       from report_shift where production_day between $1 and $2
      order by production_day, name, shift`,
    [from, to, PLANT_TIME_ZONE],
  );
  return rows as {
    day: string;
    ser: string;
    name: string;
    shift: number;
    first_shot: string | null;
    last_shot: string | null;
    shots: number;
    stops: number;
    longest_stop_s: number;
    stop_time_s: number;
  }[];
}

export async function machineHourRows({ from, to }: Range) {
  const { rows } = await historyDb().query(
    `select to_char(hour_start at time zone $3, 'YYYY-MM-DD HH24:MI') as hour, ser, name,
            shots, scrap, startup, source
       from machine_hour where hour_start >= ${WINDOW_START}
                           and hour_start < ${WINDOW_END}
      order by hour_start, name`,
    [from, to, PLANT_TIME_ZONE],
  );
  return rows as {
    hour: string;
    ser: string;
    name: string;
    shots: number;
    /** null = unknown (hour recovered from per-shot history, which has no scrap). */
    scrap: number | null;
    startup: number | null;
    source: string;
  }[];
}

export async function machineStateRows({ from, to }: Range) {
  const { rows } = await historyDb().query(
    `select ser, name, to_char(since at time zone $3, 'YYYY-MM-DD HH24:MI:SS') as since,
            to_char(until at time zone $3, 'YYYY-MM-DD HH24:MI:SS') as until,
            round(extract(epoch from until - since) / 60.0, 1) as minutes,
            status, mode, die_id, part, part_name
       from machine_state where until >= ${WINDOW_START}
                            and since < ${WINDOW_END}
      order by since, name`,
    [from, to, PLANT_TIME_ZONE],
  );
  return rows as {
    ser: string;
    name: string;
    since: string;
    until: string;
    minutes: string;
    status: number;
    mode: number;
    die_id: string | null;
    part: string | null;
    part_name: string | null;
  }[];
}

/** Calendar days (00:00–24:00) from the live feed: plant totals with scrap. */
export async function plantDayRows({ from, to }: Range) {
  const { rows } = await historyDb().query(
    `select day::text as day, shots, scrap, startup from plant_day
      where day between $1 and $2::date + 1 order by day`,
    [from, to],
  );
  return rows as { day: string; shots: number; scrap: number; startup: number }[];
}

/** Shots per production day and report shift (0 when the day is in the report but a shift had none). */
export async function shiftDays({ from, to }: Range) {
  const { rows } = await historyDb().query(
    `select d.production_day::text as day, g.shift, coalesce(sum(s.shots), 0) as shots
       from report_day d cross join generate_series(1, 3) g(shift)
       left join report_shift s on s.production_day = d.production_day and s.shift = g.shift
      where d.production_day between $1 and $2
      group by d.production_day, g.shift order by 1, 2`,
    [from, to],
  );
  return rows.map((r) => ({ day: r.day as string, shift: num(r.shift), shots: num(r.shots) }));
}

export type DayTarget = {
  day: string;
  /** Σ standard/h × 24 of the machines that ran (plant rule, 2026-10-23). */
  target: number;
  running: number;
  /** Machines that ran without a standard in Symphony (left out of the target). */
  withoutStandard: number;
  machines: { ser: string; name: string; standardPerHour: number; shots: number }[];
};

/** Daily targets saved by the collector (only from 2026-10-23 on: before, no standards). */
export async function dayTargets({ from, to }: Range): Promise<DayTarget[]> {
  const { rows } = await historyDb().query(
    `select production_day::text as day, ser, name, standard_per_hour, shots
       from machine_day_standard
      where ran and production_day between $1 and $2
      order by production_day, name`,
    [from, to],
  );
  const byDay = new Map<string, DayTarget>();
  for (const r of rows) {
    const d: DayTarget = byDay.get(r.day) ?? {
      day: r.day,
      target: 0,
      running: 0,
      withoutStandard: 0,
      machines: [],
    };
    const std = num(r.standard_per_hour);
    d.running++;
    if (std > 0) d.target += std * 24;
    else d.withoutStandard++;
    d.machines.push({ ser: r.ser, name: r.name, standardPerHour: std, shots: num(r.shots) });
    byDay.set(r.day, d);
  }
  return [...byDay.values()];
}

// ───────────── machine timeline (Historial screen) ─────────────

/** machine_state intervals overlapping [from, to), per machine serial, for the timeline. */
export async function machineStatesBetween(from: Date, to: Date) {
  const { rows } = await historyDb().query(
    `select ser, since, until, status, mode, die_id, part, part_name
       from machine_state where until >= $1 and since < $2
      order by ser, since`,
    [from, to],
  );
  return rows.map((r) => ({
    ser: r.ser as string,
    since: (r.since as Date).toISOString(),
    until: (r.until as Date).toISOString(),
    status: Number(r.status),
    mode: Number(r.mode),
    dieId: (r.die_id as string | null) ?? null,
    part: (r.part as string | null) ?? null,
    partName: (r.part_name as string | null) ?? null,
  }));
}

/** Shots and scrap per machine per hour in [from, to), for the Historial screen. */
export async function machineHoursBetween(from: Date, to: Date) {
  const { rows } = await historyDb().query(
    `select ser, name, hour_start, shots, scrap from machine_hour
      where hour_start >= $1 and hour_start < $2 order by ser, hour_start`,
    [new Date(Math.floor(from.getTime() / 3_600_000) * 3_600_000), to],
  );
  return rows.map((r) => ({
    ser: r.ser as string,
    name: r.name as string,
    hour: (r.hour_start as Date).getTime(),
    shots: Number(r.shots),
    scrap: r.scrap === null ? null : Number(r.scrap),
  }));
}
