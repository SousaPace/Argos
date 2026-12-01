import { PLANT_TIME_ZONE } from "@/history/db";
import { statistics } from "@/history/statistics";
import { Header } from "@/ui/header";
import { Banner } from "@/ui/kit";
import { StatisticsView } from "./statistics-view";

// Reads the history database on every request (the collector keeps it current).
export const dynamic = "force-dynamic";

export const metadata = { title: "Estadísticas · Argos" };

const RANGES = ["30", "90", "365", "todo"] as const;

export default async function StatisticsPage({
  searchParams,
}: {
  searchParams: Promise<{ rango?: string }>;
}) {
  const { rango } = await searchParams;
  const range = RANGES.includes(rango as (typeof RANGES)[number]) ? rango! : "90";
  // When this server read happened: the collector's freshness is measured against it, never
  // against the viewer's clock.
  const now = new Date();
  // Only the data read is guarded; rendering errors go to Next's error boundary.
  const result = await statistics(range, now).then(
    (stats) => ({ stats, error: null }),
    (e: unknown) => ({ stats: null, error: e instanceof Error ? e.message : String(e) }),
  );
  const content = result.stats ? (
    <StatisticsView
      stats={result.stats}
      range={range}
      readAt={now.toISOString()}
      timeZone={PLANT_TIME_ZONE}
    />
  ) : (
    <Banner tone="critical">
      No se pudo leer el historial ({result.error}). ¿Está creada la base IRL_DATABASE_URL y
      corriendo el recolector? (ver README)
    </Banner>
  );
  return (
    <>
      <Header active="/estadisticas" />
      <main className="p-2">{content}</main>
    </>
  );
}
