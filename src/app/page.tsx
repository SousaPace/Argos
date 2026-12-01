import { atlasDb } from "@/atlas/db";
import { partKey } from "@/atlas/part-route";
import { getPartRoutes } from "@/atlas/part-route-query";
import { getPlantMap } from "@/atlas/plant-query";
import { historyDb } from "@/history/db";
import { plantToday } from "@/planner/calendar";
import { plantWallClock } from "@/planner/now";
import { planAll, rateTables } from "@/planner/schedule";
import { SER_TO_MACHINE } from "@/planner/machines";
import { listMachineRates, listMolds, listOrders } from "@/planner/store";
import { machineKey, upcomingMoldChanges, type UpcomingMoldChange } from "@/planner/upcoming";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { listBoxes } from "@/warehouse/store";
import { getMachineStatus, getScrapCauses } from "@/symphony/client";
import { Header } from "@/ui/header";
import { PlantMapView } from "./plant-map";

// Always read at request time: positions change with every scan, machine status every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export default async function Home() {
  const [data, machineStatus, plan, boxes, program] = await Promise.all([
    getPlantMap(atlasDb()),
    getMachineStatus(),
    getOfficialPlan(),
    // the warehouse list must not take the map down: no boxes if its database is unreachable
    listBoxes(historyDb()).catch(() => []),
    // the Planeador's program (read-only), for the upcoming mold changes; null = unreachable
    Promise.all([listOrders(historyDb()), listMolds(historyDb()), listMachineRates(historyDb())]).catch(
      () => null,
    ),
  ]);
  // Next mold change per machine: the program's dates (same as the Gantt) against the mold Symphony
  // says is mounted now. Computed here so the client gets the short list, not the whole program.
  // Without Symphony nothing is known to be mounted: no list (it would show every machine).
  let moldChanges: UpcomingMoldChange[] | null = null;
  if (program && machineStatus) {
    const [orders, molds, machineRates] = program;
    const now = new Date();
    const plans = planAll(orders, rateTables(molds, machineRates), plantToday(TIME_ZONE, now));
    // by serial, not by name: "DCM 51" is on the feed twice (DA6005 offline, DCM51 the real one)
    const mounted = new Map(
      machineStatus.machines.flatMap((m) => {
        const name = SER_TO_MACHINE.get(m.ser);
        return name ? [[machineKey(name), m.detail.dieId] as const] : [];
      }),
    );
    moldChanges = upcomingMoldChanges(plans, mounted, plantWallClock(now, TIME_ZONE));
  }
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
          moldChanges={moldChanges}
        />
      </main>
    </>
  );
}
