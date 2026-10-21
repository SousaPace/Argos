import { atlasDb } from "@/atlas/db";
import { getPlantMap } from "@/atlas/plant-query";
import { PlantMapView } from "./plant-map";

// Always read Atlas at request time: positions change with every scan.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function Home() {
  const data = await getPlantMap(atlasDb());
  return (
    <>
      <header className="flex h-12 items-center gap-3 bg-brand px-3 text-brand-ink">
        <span className="text-sm font-black tracking-[0.2em]">IRL TRACKING</span>
        <span className="text-sm opacity-80">Mapa de planta · datos de Atlas (solo lectura)</span>
      </header>
      <main className="p-2">
        <PlantMapView data={data} timeZone={TIME_ZONE} />
      </main>
    </>
  );
}
