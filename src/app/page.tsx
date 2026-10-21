import Image from "next/image";
import { atlasDb } from "@/atlas/db";
import { getPlantMap } from "@/atlas/plant-query";
import { getMachineStatus } from "@/symphony/client";
import { PlantMapView } from "./plant-map";

// Always read at request time: positions change with every scan, machine status every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function Home() {
  const [data, machineStatus] = await Promise.all([getPlantMap(atlasDb()), getMachineStatus()]);
  return (
    <>
      <header className="flex h-12 items-center bg-brand px-3">
        {/* Official logo, light version for the dark header (original 552 × 122). */}
        <Image
          src="/brand/orion-castings-light.png"
          alt="Orion Castings"
          width={552}
          height={122}
          priority
          className="h-8 w-auto"
        />
      </header>
      <main className="p-2">
        <PlantMapView data={data} machineStatus={machineStatus} timeZone={TIME_ZONE} />
      </main>
    </>
  );
}
