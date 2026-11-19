/**
 * History collector: keeps saving the die cast monitoring service into IRL_DATABASE_URL, whether
 * or not anyone has the screens open. Usage: pnpm collector (runs until stopped).
 *
 *  - every minute: each machine's status / mode / die / part (state intervals);
 *  - every 5 minutes: hourly shots per machine (last 24 h) and daily totals (last 10 days), so an
 *    outage under a day fills itself back in;
 *  - every hour: the Stoppage Report of the last closed production days, if missing.
 * Read-only towards the service; one request at a time.
 */
import "./env.mts";
import { historyDb, migrate, PLANT_TIME_ZONE } from "../src/history/db";
import {
  daysBetween,
  lastClosedReportDay,
  missingReportDays,
  recordBuckets,
  recordJob,
  recordReport,
  recordStates,
} from "../src/history/record";
import { getMachineStatus } from "../src/symphony/fetch";
import { StoppageReportSession } from "../src/symphony/stoppage-report";

const STATE_EVERY_MS = 60_000;
const BUCKETS_EVERY_MS = 5 * 60_000;
const REPORTS_EVERY_MS = 60 * 60_000;
// Re-check this many closed days for missing reports, so an outage (PC off over a weekend) is
// filled in when the collector comes back. Was 3: a 4-day outage lost 2026-10-23.
const REPORT_DAYS_BACK = 31;

const base = process.env.SYMPHONY_URL;
if (!base) throw new Error("SYMPHONY_URL is not set");
const db = historyDb();
await migrate(db);

const log = (msg: string) => console.log(`${new Date().toISOString()}  ${msg}`);
let lastBuckets = 0;
let lastReports = 0;

async function job(name: string, run: () => Promise<string | void>) {
  try {
    const note = await run();
    await recordJob(db, name);
    if (note) log(`${name}: ${note}`);
  } catch (e) {
    log(`${name}: ERROR ${e instanceof Error ? e.message : String(e)}`);
    await recordJob(db, name, e).catch(() => {});
  }
}

async function tick() {
  const now = new Date();
  const feed = await getMachineStatus();
  if (!feed) {
    await job("estado", async () => {
      throw new Error("the monitoring service did not answer");
    });
  } else {
    await job("estado", () => recordStates(db, feed, now));
    if (now.getTime() - lastBuckets >= BUCKETS_EVERY_MS) {
      await job("disparos", async () => {
        if (!(await recordBuckets(db, feed, now, PLANT_TIME_ZONE)))
          return "skipped (hour boundary)";
        lastBuckets = now.getTime();
        return `saved ${feed.machines.length} machines`;
      });
    }
  }
  if (now.getTime() - lastReports >= REPORTS_EVERY_MS) {
    lastReports = now.getTime();
    await job("reporte", async () => {
      const to = lastClosedReportDay(now, PLANT_TIME_ZONE);
      const from = daysBetween("2000-01-01", to).at(-REPORT_DAYS_BACK)!;
      const saved = new Set(
        (
          await db.query<{ d: string }>(
            "select production_day::text as d from report_day where production_day between $1 and $2",
            [from, to],
          )
        ).rows.map((r) => r.d),
      );
      const missing = missingReportDays(saved, to, REPORT_DAYS_BACK);
      if (!missing.length) return;
      const session = new StoppageReportSession(base!);
      for (const day of missing) await recordReport(db, await session.day(day), PLANT_TIME_ZONE);
      return `stoppage report saved: ${missing.join(", ")}`;
    });
  }
}

log(`collector started (every ${STATE_EVERY_MS / 1000} s)`);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    stopping = true;
  });
while (!stopping) {
  const started = Date.now();
  await tick();
  const wait = STATE_EVERY_MS - (Date.now() - started);
  for (let t = 0; t < wait && !stopping; t += 1000) await new Promise((r) => setTimeout(r, 1000));
}
await db.end();
log("collector stopped");
