/**
 * Read-only audit of IRL Tracking's production figures against the history database, so any
 * number on screen can be reproduced and defended (docs/METRICAS.md):
 *
 *   pnpm audit:metrics [--from 2026-10-20] [--to 2026-10-29]
 *
 * - capture per expected machine-hour, per production day of the window;
 * - agreement live hourly ↔ Stoppage Report on every production day the hourly history covers fully;
 * - Stoppage Report days that came back empty (not zero until confirmed) and days never saved;
 * - the machine universe (Symphony vs map) and data anomalies (duplicates, negatives, …).
 *
 * Only SELECTs on IRL's own database. Never touches Atlas.
 */
import "./env.mts";
import { parseArgs } from "node:util";
import { historyDb, PLANT_TIME_ZONE } from "../src/history/db";
import { daysBetween } from "../src/history/record";
import { hourlyTotals } from "../src/metrics/hourly";
import { NOT_CAPTURED, machineUniverse } from "../src/metrics/machines";
import { captureLevel } from "../src/metrics/quality";
import { dailyAverage, reconcileDay } from "../src/metrics/report-days";

const { values } = parseArgs({ options: { from: { type: "string" }, to: { type: "string" } } });
const db = historyDb();
const to = values.to ?? new Date().toISOString().slice(0, 10);
const from = values.from ?? daysBetween("2000-01-01", to).at(-10)!;

const hours = (
  await db.query(
    `select ser, name, hour_start, shots, scrap from machine_hour
      where hour_start >= ($1::date + time '06:00') at time zone $3
        and hour_start < ($2::date + 1 + time '06:00') at time zone $3`,
    [from, to, PLANT_TIME_ZONE],
  )
).rows.map((r) => ({
  ser: r.ser as string,
  name: r.name as string,
  hour: (r.hour_start as Date).getTime(),
  shots: Number(r.shots),
  scrap: r.scrap === null ? null : Number(r.scrap),
}));
const universe = machineUniverse(hours.map((h) => ({ ser: h.ser, name: h.name })));
const sers = universe.map((m) => m.ser);

const report = (
  await db.query(
    `select d.production_day::text as day, d.machines, coalesce(sum(s.shots), 0)::int as shots
       from report_day d left join report_shift s using (production_day)
      where d.production_day between $1 and $2 group by 1, 2 order by 1`,
    [from, to],
  )
).rows as { day: string; machines: number; shots: number }[];

/** 06:00 plant time of a production day, as an instant (plant zone has no daylight saving). */
const sixAm = async (day: string) =>
  (
    await db.query(`select (($1::date + time '06:00') at time zone $2) as t`, [
      day,
      PLANT_TIME_ZONE,
    ])
  ).rows[0].t.getTime() as number;

console.log(`IRL Tracking — auditoría de métricas · ${from} → ${to} · ${PLANT_TIME_ZONE}\n`);
console.log(
  "Día prod. (6:00→6:00) | captura máquina-hora | disparos (hora) | Stoppage Report | concordancia",
);
for (const day of daysBetween(from, to)) {
  const a = await sixAm(day);
  const b = a + 24 * 3_600_000;
  const { totals } = hourlyTotals(hours, sers, a, b, {
    timeZone: PLANT_TIME_ZONE,
    window: "día de producción del Stoppage Report",
  });
  const r = report.find((x) => x.day === day);
  // Agreement only on hours that exist for the whole universe AND the full day.
  const hoursCovered =
    new Set(hours.filter((h) => h.hour >= a && h.hour < b).map((h) => h.hour)).size / 24;
  const agreement = !r
    ? "sin reporte guardado"
    : r.machines === 0
      ? "reporte vacío (sin confirmar)"
      : (() => {
          const ag = reconcileDay(totals.value.shots, hoursCovered, r.shots);
          return ag.status === "not_compared"
            ? `no comparable: ${ag.reason}`
            : `${ag.status === "agrees" ? "concuerda" : "DIFIERE"} (${(ag.diffPct * 100).toFixed(3)} %)`;
        })();
  console.log(
    `${day} | ${(totals.capture.coverage * 100).toFixed(1).padStart(5)} % ${captureLevel(totals.capture).padEnd(12)} | ${String(totals.value.shots).padStart(7)} | ${String(r?.shots ?? "—").padStart(7)} | ${agreement}`,
  );
}

const avg = dailyAverage(
  report.map((r) => ({ day: r.day, shots: r.shots, machines: r.machines })),
  daysBetween(from, to),
);
console.log(
  `\nPromedio por día con producción (Stoppage Report): ${avg.perProductionDay?.toFixed(0) ?? "—"} (${avg.productionDays} días)`,
);
console.log(
  `Días con reporte vacío, sin confirmar (excluidos): ${avg.unconfirmedDays.join(", ") || "ninguno"}`,
);
console.log(`Días sin reporte guardado: ${avg.missingDays.join(", ") || "ninguno"}`);

const { issues } = hourlyTotals(
  hours,
  sers,
  Math.min(...hours.map((h) => h.hour)),
  Math.max(...hours.map((h) => h.hour)) + 1,
  {
    timeZone: PLANT_TIME_ZONE,
    window: "todo el periodo",
    ceiling: 400,
  },
);
console.log(`\nUniverso: ${universe.length} entradas de Symphony`);
for (const m of universe.filter((m) => !m.slot || m.duplicateOf))
  console.log(
    `  ${m.ser} (${m.name}): ${m.duplicateOf ? `duplicado de ${m.duplicateOf}` : "fuera del mapa — se incluye en totales"}`,
  );
console.log(`En piso sin captura de Symphony: ${NOT_CAPTURED.join(", ")}`);
console.log(
  `Anomalías en el historial por hora: ${issues.length ? issues.map((i) => i.kind).join(", ") : "ninguna"}`,
);
await db.end();
