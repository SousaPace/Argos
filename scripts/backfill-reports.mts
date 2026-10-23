/**
 * Loads Symphony's Stoppage Report history (per production day, per its shifts) into
 * IRL_DATABASE_URL. Resumable: days already saved are skipped unless --force.
 *
 *   pnpm backfill --from 2024-01-01 [--to 2026-10-20] [--force] [--delay 800]
 *
 * One request at a time with a pause between them (--delay ms) to stay light on the plant's
 * server; walking a month of days takes ~2 requests per day.
 */
import "./env.mts";
import { parseArgs } from "node:util";
import { historyDb, migrate, PLANT_TIME_ZONE } from "../src/history/db";
import { daysBetween, lastClosedReportDay, recordReport } from "../src/history/record";
import { StoppageReportSession } from "../src/symphony/stoppage-report";

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    to: { type: "string" },
    force: { type: "boolean", default: false },
    delay: { type: "string", default: "800" },
  },
});
if (!values.from) throw new Error("--from YYYY-MM-DD is required");
const base = process.env.SYMPHONY_URL;
if (!base) throw new Error("SYMPHONY_URL is not set");

const db = historyDb();
await migrate(db);
const to = values.to ?? lastClosedReportDay(new Date(), PLANT_TIME_ZONE);
const have = new Set(
  (await db.query<{ d: string }>("select production_day::text as d from report_day")).rows.map(
    (r) => r.d,
  ),
);
const days = daysBetween(values.from, to).filter((d) => values.force || !have.has(d));
console.log(`${days.length} days to load (${values.from} → ${to})`);

let session = new StoppageReportSession(base, Number(values.delay));
let done = 0;
const failed: string[] = [];
for (const day of days) {
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    try {
      const report = await session.day(day);
      await recordReport(db, report, PLANT_TIME_ZONE);
      ok = true;
      const shots = report.machines.reduce(
        (a, m) => a + m.shifts.reduce((b, s) => b + s.shots, 0),
        0,
      );
      done++;
      console.log(
        `${day}  ${report.machines.length} machines  ${shots} shots  (${done}/${days.length})`,
      );
    } catch (e) {
      console.log(`${day}  attempt ${attempt} failed: ${e instanceof Error ? e.message : e}`);
      session = new StoppageReportSession(base, Number(values.delay)); // start over cleanly
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
  if (!ok) failed.push(day);
}
console.log(
  `Done: ${done} saved, ${failed.length} failed${failed.length ? `: ${failed.join(", ")}` : ""}`,
);
await db.end();
