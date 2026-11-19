/**
 * Rebuilds machine_hour (shots per machine per hour) for closed production days by counting each
 * shot in Symphony's per-shot history (DetailMethods.asmx/GetSpcForTimeline, the "Machine
 * Activity" screen), and checks every machine-day against the Stoppage Report (report_shift).
 * READ-ONLY towards Symphony, one request at a time with a pause. Resumable.
 *
 *   pnpm recover:hours [--from 2023-10-15] [--to 2026-11-02] [--delay 500] [--dry-run]
 *
 * Rules (same as docs/METRICAS.md):
 * - Only hours with NO complete row are written (source 'disparos'). A live row last saved while
 *   its hour was still open (the collector stopped mid-hour, e.g. 31 shots at 17:13) is incomplete
 *   and gets replaced; complete live rows are never touched, and the collector overwrites a
 *   recovered hour if it later reads it live.
 * - That history has each shot's time but no scrap/startup: those stay NULL (unknown), never 0.
 * - Only production days whose Stoppage Report was saved and is not empty, and only machines that
 *   report lists. A machine the report gives 0 shots gets 24 zero hours without asking Symphony;
 *   a machine it does not list, an empty report day (pending with Production) or a failed request
 *   is not written (stays unknown).
 * - A machine-day whose counted shots differ from the report is still saved (the counts are what
 *   Symphony recorded shot by shot) and listed at the end.
 * Validated 2026-11-03: DCM 42 30-oct 8–13 h 603 = 603 live; DCM 42 15-ene-2025 521 = 521 and
 * DCM 12 21-oct-2025 1753 = 1753 against the Stoppage Report.
 */
import "./env.mts";
import { parseArgs } from "node:util";
import { historyDb, migrate, PLANT_TIME_ZONE } from "../src/history/db";

const H = 3_600_000;
/** A live row last saved before its hour closed (collector stopped mid-hour). */
const INCOMPLETE = "(h.source = 'live' and h.updated_at < h.hour_start + interval '1 hour')";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    to: { type: "string" },
    delay: { type: "string", default: "500" },
    "dry-run": { type: "boolean", default: false },
  },
});
const base = process.env.SYMPHONY_URL;
if (!base) throw new Error("SYMPHONY_URL is not set");
const delay = Number(values.delay);
const dryRun = values["dry-run"];

const db = historyDb();
await migrate(db);

// Production days (6:00 → 6:00) with a non-empty Stoppage Report, newest first: the most useful
// history lands first if the run is stopped.
const days = (
  await db.query<{ day: string; start: Date }>(
    `select production_day::text as day, window_start as start from report_day
      where machines > 0
        and production_day >= coalesce($1::date, '-infinity')
        and production_day <= coalesce($2::date, 'infinity')
      order by production_day desc`,
    [values.from ?? null, values.to ?? null],
  )
).rows;

const local = new Intl.DateTimeFormat("en-US", {
  timeZone: PLANT_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});
/** Symphony's format, plant local time: "10-31-2026 1:00:00 PM". */
function symphonyTime(ms: number): string {
  const p = Object.fromEntries(local.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.month}-${p.day}-${p.year} ${p.hour}:${p.minute}:${p.second} ${p.dayPeriod}`;
}

async function shotTimes(ser: string, start: number, end: number): Promise<number[]> {
  const res = await fetch(new URL("DetailMethods.asmx/GetSpcForTimeline", base), {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      pSerialNumber: ser,
      pStartDate: symphonyTime(start),
      pEndDate: symphonyTime(end),
    }),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { d: { id: number; t: string }[] | null };
  if (!Array.isArray(body.d)) throw new Error("unexpected answer");
  const seen = new Set<number>();
  const out: number[] = [];
  for (const shot of body.d) {
    if (seen.has(shot.id)) continue;
    seen.add(shot.id);
    const ms = Number(/\d+/.exec(shot.t)?.[0]);
    if (ms >= start && ms < end) out.push(ms);
  }
  return out;
}

console.log(`${days.length} production days with a Stoppage Report${dryRun ? " (dry run)" : ""}`);
let hoursSaved = 0;
let requests = 0;
let matched = 0;
const mismatched: string[] = [];
const failed: string[] = [];
for (const [i, { day, start: dayStart }] of days.entries()) {
  const start = dayStart.getTime();
  const end = start + 24 * H;
  const machines = (
    await db.query<{ ser: string; name: string; shots: number; have: number }>(
      `select s.ser, max(s.name) as name, sum(s.shots)::int as shots,
              (select count(*) from machine_hour h
                where h.ser = s.ser and h.hour_start >= $2 and h.hour_start < $3
                  and not ${INCOMPLETE})::int as have
         from report_shift s where s.production_day = $1 group by s.ser order by s.ser`,
      [day, new Date(start), new Date(end)],
    )
  ).rows.filter((m) => m.have < 24);
  let dayHours = 0;
  for (const m of machines) {
    let shots: number[] | null = m.shots === 0 ? [] : null;
    for (let attempt = 1; attempt <= 3 && !shots; attempt++) {
      try {
        requests++;
        shots = await shotTimes(m.ser, start, end);
      } catch (e) {
        console.log(
          `${day} ${m.name}: attempt ${attempt} failed: ${e instanceof Error ? e.message : e}`,
        );
        await new Promise((r) => setTimeout(r, 5000 * attempt));
      } finally {
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    if (!shots) {
      failed.push(`${day} ${m.name}`);
      continue;
    }
    if (shots.length === m.shots) matched++;
    else mismatched.push(`${day} ${m.name}: ${shots.length} counted vs ${m.shots} report`);
    const perHour = new Map<number, number>();
    for (let t = start; t < end; t += H) perHour.set(t, 0);
    for (const ms of shots) {
      const h = Math.floor(ms / H) * H;
      perHour.set(h, (perHour.get(h) ?? 0) + 1);
    }
    if (!dryRun) {
      const r = await db.query(
        `insert into machine_hour (ser, hour_start, name, shots, scrap, startup, source, updated_at)
         select $1, to_timestamp(t.h / 1000.0), $2, t.shots, null, null, 'disparos', now()
           from unnest($3::bigint[], $4::int[]) as t(h, shots)
         on conflict (ser, hour_start) do update
           set shots = excluded.shots, scrap = null, startup = null, source = 'disparos',
               updated_at = excluded.updated_at
           where ${INCOMPLETE.replaceAll("h.", "machine_hour.")}`,
        [m.ser, m.name, [...perHour.keys()], [...perHour.values()]],
      );
      dayHours += r.rowCount ?? 0;
    } else dayHours += 24 - m.have;
  }
  hoursSaved += dayHours;
  console.log(
    `${day}  ${machines.length} machines, ${dayHours} hours  (${i + 1}/${days.length}, ${requests} requests)`,
  );
}
console.log(
  `Done: ${hoursSaved} machine-hours ${dryRun ? "would be saved" : "saved"}; ` +
    `${matched} machine-days match the Stoppage Report, ${mismatched.length} differ, ` +
    `${failed.length} failed.` +
    (mismatched.length ? `\nDiffer:\n  ${mismatched.join("\n  ")}` : "") +
    (failed.length ? `\nFailed (not written):\n  ${failed.join("\n  ")}` : ""),
);
await db.end();
