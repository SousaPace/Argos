import Image from "next/image";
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
        <PlantMapView data={data} timeZone={TIME_ZONE} />
      </main>
    </>
  );
}
