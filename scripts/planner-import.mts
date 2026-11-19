/**
 * Fills the planner's mold table (pnpm planner:import [path to Db personal.xlsm]):
 * 1. cavities and shots/h per mold from the Excel's "Sheet1";
 * 2. the die mounted now on every machine, with its cavities and rate, from Symphony.
 * Rows corrected by hand on /planeador are never overwritten. Read-only on the Excel and Symphony.
 */
import "./env.mts";
import ExcelJS from "exceljs";
import { historyDb, migrate, PLANT_TIME_ZONE } from "../src/history/db";
import { plantToday } from "../src/planner/calendar";
import { moldsFromSheet } from "../src/planner/excel";
import { upsertMolds } from "../src/planner/store";
import { syncFromSymphony } from "../src/planner/symphony";

const file = process.argv[2] ?? "/mnt/c/Users/q6ujxs1/Downloads/Db personal.xlsm";
const db = historyDb();
await migrate(db);

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const ws = wb.getWorksheet("Sheet1");
if (!ws) throw new Error(`${file} has no "Sheet1"`);
const rows: unknown[][] = [];
ws.eachRow({ includeEmpty: false }, (row) => {
  // exceljs rows are 1-based; formula cells carry their cached result
  const values = (row.values as unknown[]).slice(1);
  rows.push(values.map((v) => (v && typeof v === "object" && "result" in v ? v.result : v)));
});
const molds = moldsFromSheet(rows);
const changed = await upsertMolds(db, molds);
console.log(
  `Excel: ${molds.length} moldes (${molds.filter((m) => m.cavities).length} con cavidades, ` +
    `${molds.filter((m) => m.cavities && m.shotsPerHour).length} con cavidades y tiros/h); ${changed} guardados.`,
);

const sync = await syncFromSymphony(db, plantToday(PLANT_TIME_ZONE));
console.log(`Symphony: ${sync.read.length} moldes montados leídos.`);
for (const s of sync.skipped) console.log(`  · ${s.machine}: ${s.why}`);
await db.end();
