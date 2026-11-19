import { machineHoursBetween, machineStatesBetween } from "@/history/queries";
import { NOT_CAPTURED, machineUniverse } from "@/metrics/machines";
import { MACHINE_NAMES } from "@/plant-map/machine-names";
import { Header } from "@/ui/header";
import { RANGES, type RangeKey } from "@/history/timeline-ranges";
import { HistoryView } from "./history-view";

// Reads the history database on every request (the collector keeps it current).
export const dynamic = "force-dynamic";

export const metadata = { title: "Historial · IRL Tracking" };

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ rango?: string }>;
}) {
  const { rango } = await searchParams;
  const range: RangeKey = rango && rango in RANGES ? (rango as RangeKey) : "24h";
  const to = new Date();
  const from = new Date(to.getTime() - RANGES[range].hours * 3_600_000);
  // Only the data read is guarded; rendering errors go to Next's error boundary.
  const result = await Promise.all([
    machineStatesBetween(from, to),
    machineHoursBetween(from, to),
  ]).then(
    ([rows, hours]) => ({ rows, hours, error: null }),
    (e: unknown) => ({
      rows: null,
      hours: null,
      error: e instanceof Error ? e.message : String(e),
    }),
  );
  // Every machine Symphony reports, drawn on the map or not (DCM 47), then the floor machines
  // Symphony does not capture (no data, never zero).
  const universe = machineUniverse([
    ...Object.values(MACHINE_NAMES).flatMap((m) => (m.ser ? [{ ser: m.ser, name: m.name }] : [])),
    ...(result.hours ?? []).map((h) => ({ ser: h.ser, name: h.name })),
  ]);
  const machines = [
    ...universe,
    ...NOT_CAPTURED.map((name) => ({ name, ser: null, slot: null, duplicateOf: null })),
  ];
  return (
    <>
      <Header active="/historial" />
      <main className="p-2">
        {result.rows && result.hours ? (
          <HistoryView
            rows={result.rows}
            hours={result.hours}
            machines={machines}
            from={from.getTime()}
            to={to.getTime()}
            range={range}
            timeZone={TIME_ZONE}
          />
        ) : (
          <p className="rounded border-2 border-hold bg-hold-bg p-4 font-bold text-hold">
            No se pudo leer el historial ({result.error}). ¿Está creada la base IRL_DATABASE_URL y
            corriendo el recolector? (ver README)
          </p>
        )}
      </main>
    </>
  );
}
