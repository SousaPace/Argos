import type { Pool } from "pg";
import type { StoppageReport } from "../symphony/stoppage-report";
import { sinceDayStart } from "../symphony/production";
import type { MachineFeed, MachineStatus } from "../symphony/status";

/**
 * Writes what the monitoring service says into the history database, idempotently: running the
 * same step twice leaves the same rows.
 */

/** Longest gap between two samples that still counts as the same state interval. */
export const STATE_MAX_GAP_MS = 3 * 60_000;

export type LastState = {
  id: number;
  until: Date;
  status: number;
  mode: number;
  die_id: string | null;
  part: string | null;
};

/** True when the sample continues the machine's last interval (same state, no collection gap). */
export function continuesState(last: LastState | null, m: MachineStatus, now: Date): boolean {
  return (
    last !== null &&
    now.getTime() - last.until.getTime() <= STATE_MAX_GAP_MS &&
    last.status === m.status &&
    last.mode === m.mode &&
    last.die_id === m.detail.dieId &&
    last.part === m.part
  );
}

/** One sample of every machine's status/mode/die/part: extend its interval or open a new one. */
export async function recordStates(db: Pool, feed: MachineFeed, now: Date): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<LastState & { ser: string }>(
      `select distinct on (ser) id, ser, until, status, mode, die_id, part
         from machine_state order by ser, since desc`,
    );
    const last = new Map(rows.map((r) => [r.ser, r]));
    for (const m of feed.machines) {
      const prev = last.get(m.ser) ?? null;
      if (continuesState(prev, m, now)) {
        await client.query("update machine_state set until = $2 where id = $1", [prev!.id, now]);
      } else {
        await client.query(
          `insert into machine_state (ser, name, since, until, status, mode, die_id, part, part_name)
           values ($1, $2, $3, $3, $4, $5, $6, $7, $8)`,
          [m.ser, m.name, now, m.status, m.mode, m.detail.dieId, m.part, m.partName],
        );
      }
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

/** Plant-local hour and minute of `now`. */
export function plantClock(now: Date, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { hour: get("hour") % 24, minute: get("minute") };
}

/**
 * The feed's history arrays are indexed by "hours / days ago" from the service's own clock. Only
 * write them when our clock agrees with its hour and we are not near an hour boundary, so an
 * array that rolls over between its clock and ours is never stored one slot off.
 */
export function bucketsAligned(feedHour: number, now: Date, timeZone: string): boolean {
  const { hour, minute } = plantClock(now, timeZone);
  return hour === feedHour && minute >= 2 && minute <= 57;
}

/** Upserts hourly shots per machine (24 h), daily shots per machine and plant days (10 days). */
export async function recordBuckets(
  db: Pool,
  feed: MachineFeed,
  now: Date,
  timeZone: string,
): Promise<boolean> {
  if (!bucketsAligned(feed.hour, now, timeZone)) return false;
  const client = await db.connect();
  try {
    await client.query("begin");
    for (const m of feed.machines) {
      const d = m.detail;
      await client.query(
        `insert into machine_hour (ser, hour_start, name, shots, scrap, startup, updated_at)
         select $1, (date_trunc('hour', $3::timestamptz at time zone $4) - (t.i - 1) * interval '1 hour')
                    at time zone $4, $2, t.shots, t.scrap, t.startup, $3
           from unnest($5::int[], $6::int[], $7::int[]) with ordinality as t(shots, scrap, startup, i)
         on conflict (ser, hour_start) do update
           set name = excluded.name, shots = excluded.shots, scrap = excluded.scrap,
               startup = excluded.startup, source = 'live', updated_at = excluded.updated_at`,
        [m.ser, m.name, now, timeZone, d.hourlyShots, d.hourlyScrap, d.hourlyStartup],
      );
      await client.query(
        `insert into machine_day (ser, day, name, shots, updated_at)
         select $1, ($3::timestamptz at time zone $4)::date - (t.i - 1)::int, $2, t.shots, $3
           from unnest($5::int[]) with ordinality as t(shots, i)
         on conflict (ser, day) do update
           set name = excluded.name, shots = excluded.shots, updated_at = excluded.updated_at`,
        [m.ser, m.name, now, timeZone, d.dailyShots],
      );
    }
    const p = feed.plant;
    await client.query(
      `insert into plant_day (day, shots, scrap, startup, updated_at)
       select ($1::timestamptz at time zone $2)::date - (t.i - 1)::int, t.shots, t.scrap, t.startup, $1
         from unnest($3::int[], $4::int[], $5::int[]) with ordinality as t(shots, scrap, startup, i)
       on conflict (day) do update
         set shots = excluded.shots, scrap = excluded.scrap, startup = excluded.startup,
             updated_at = excluded.updated_at`,
      [now, timeZone, p.dailyShots, p.dailyScrap, p.dailyStartup],
    );
    // Each machine's standard and whether it ran this production day (for the daily target).
    for (const m of feed.machines) {
      const shots = sinceDayStart(m.detail.hourlyShots, feed.hour);
      await client.query(
        `insert into machine_day_standard
           (production_day, ser, name, standard_per_hour, ran, shots, updated_at)
         values ((($1::timestamptz at time zone $2) - interval '6 hours')::date, $3, $4, $5, $6, $7, $1)
         on conflict (production_day, ser) do update
           set name = excluded.name,
               standard_per_hour = coalesce(nullif(excluded.standard_per_hour, 0),
                                            machine_day_standard.standard_per_hour),
               ran = machine_day_standard.ran or excluded.ran,
               shots = excluded.shots, updated_at = excluded.updated_at`,
        [now, timeZone, m.ser, m.name, m.detail.standardPerHour || 0, shots > 0, shots],
      );
    }
    await client.query("commit");
    return true;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

/** Stores one production day of the Stoppage Report (replacing it if it was already there). */
export async function recordReport(
  db: Pool,
  report: StoppageReport,
  timeZone: string,
): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("delete from report_shift where production_day = $1", [report.day]);
    for (const m of report.machines) {
      for (const s of m.shifts) {
        await client.query(
          `insert into report_shift (production_day, ser, name, shift, first_shot, last_shot,
                                     shots, stops, longest_stop_s, stop_time_s)
           values ($1, $2, $3, $4, $5::timestamp at time zone $11, $6::timestamp at time zone $11,
                   $7, $8, $9, $10)`,
          [
            report.day,
            m.ser,
            m.name,
            s.shift,
            s.firstShot,
            s.lastShot,
            s.shots,
            s.stops,
            s.longestStopS,
            s.stopTimeS,
            timeZone,
          ],
        );
      }
    }
    await client.query(
      `insert into report_day (production_day, window_start, machines, fetched_at)
       values ($1, $2::timestamp at time zone $4, $3, now())
       on conflict (production_day) do update
         set window_start = excluded.window_start, machines = excluded.machines,
             fetched_at = excluded.fetched_at`,
      [report.day, report.windowStart, report.machines.length, timeZone],
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

/** Records the outcome of a collector job (shown on screen as "last saved at…"). */
export async function recordJob(db: Pool, job: string, error?: unknown): Promise<void> {
  if (error === undefined) {
    await db.query(
      `insert into collector_status (job, last_ok) values ($1, now())
       on conflict (job) do update set last_ok = now()`,
      [job],
    );
  } else {
    const message = error instanceof Error ? error.message : String(error);
    await db.query(
      `insert into collector_status (job, last_error, last_error_at) values ($1, $2, now())
       on conflict (job) do update set last_error = $2, last_error_at = now()`,
      [job, message.slice(0, 500)],
    );
  }
}

/**
 * Last production day the Stoppage Report has complete: its window runs 6:00 → 6:00, so day D is
 * closed at 6:00 of D+1 (waiting until 6:30 to let the service settle). "YYYY-MM-DD".
 */
export function lastClosedReportDay(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const today = Date.UTC(get("year"), get("month") - 1, get("day"));
  const closedYesterday = get("hour") * 60 + get("minute") >= 6 * 60 + 30;
  return new Date(today - (closedYesterday ? 1 : 2) * 86_400_000).toISOString().slice(0, 10);
}

/** Days from `from` to `to` inclusive ("YYYY-MM-DD"). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * Closed report days to (re)fetch: every day of the last `daysBack` closed days not saved yet.
 * Long enough to cover a collector outage (a PC restart over a weekend lost 23/10 when this was
 * 3); a saved day is never fetched again, so a wide window costs one query, not requests.
 */
export function missingReportDays(
  have: Set<string>,
  lastClosed: string,
  daysBack: number,
): string[] {
  const from = new Date(Date.parse(`${lastClosed}T00:00:00Z`) - (daysBack - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return daysBetween(from, lastClosed).filter((d) => !have.has(d));
}
