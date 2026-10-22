import { atlasDb } from "@/atlas/db";
import { getPlantMap } from "@/atlas/plant-query";
import { getMachineStatus } from "@/symphony/client";
import { Header } from "@/ui/header";
import { PlantMapView } from "./plant-map";

// Always read at request time: positions change with every scan, machine status every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function Home() {
  const [data, machineStatus] = await Promise.all([getPlantMap(atlasDb()), getMachineStatus()]);
  return (
    <>
      <Header active="/" />
      <main className="p-2">
        <PlantMapView data={data} machineStatus={machineStatus} timeZone={TIME_ZONE} />
      </main>
    </>
  );
}
