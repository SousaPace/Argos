import { atlasDb } from "@/atlas/db";
import { partKey } from "@/atlas/part-route";
import { getPartRoutes } from "@/atlas/part-route-query";
import { getPlantMap } from "@/atlas/plant-query";
import { historyDb } from "@/history/db";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { listBoxes } from "@/warehouse/store";
import { getMachineStatus, getScrapCauses } from "@/symphony/client";
import { Header } from "@/ui/header";
import { PlantMapView } from "./plant-map";

// Always read at request time: positions change with every scan, machine status every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function Home() {
  const [data, machineStatus, plan, boxes] = await Promise.all([
    getPlantMap(atlasDb()),
    getMachineStatus(),
    getOfficialPlan(),
    // the warehouse list must not take the map down: no boxes if its database is unreachable
    listBoxes(historyDb()).catch(() => []),
  ]);
  // Route in Atlas of every part the die cast screen says a machine is running.
  const parts = [...new Set((machineStatus?.machines ?? []).flatMap((m) => partKey(m.part) ?? []))];
  const [routes, scrapCauses] = await Promise.all([
    getPartRoutes(atlasDb(), parts),
    // why the scrap, only for machines over 50 % this shift (Symphony's per-shot data)
    getScrapCauses(machineStatus),
  ]);
  return (
    <>
      <Header active="/" />
      <main className="p-2">
        <PlantMapView
          data={data}
          machineStatus={machineStatus}
          scrapCauses={scrapCauses}
          routes={routes}
          plan={plan}
          boxes={boxes}
          timeZone={TIME_ZONE}
        />
      </main>
    </>
  );
}
