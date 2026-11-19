import { atlasDb } from "@/atlas/db";
import { getPartRoutes } from "@/atlas/part-route-query";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { areasFromLayout, racksFromLayout } from "@/warehouse/racks";
import { listBoxes } from "@/warehouse/store";
import { WarehouseCapture } from "./warehouse-capture";

/**
 * Capture of the boxes already in the finished goods warehouse (racks A/B … M). Not in the
 * navigation: open /almacen directly. No key (dropped 2026-11-04 at the plant's request).
 */
export const metadata = { title: "Almacén FG · captura · IRL Tracking" };
export const dynamic = "force-dynamic";

export default async function WarehousePage() {
  const [plan, boxes, products] = await Promise.all([
    getOfficialPlan(),
    listBoxes(historyDb()),
    atlasDb()
      .query<{ part_number: string }>("select part_number from product order by part_number")
      .then((r) => r.rows.map((x) => x.part_number)),
  ]);
  const routes = await getPartRoutes(atlasDb(), products);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: PLANT_TIME_ZONE }).format(new Date());
  return (
    <WarehouseCapture
      racks={plan ? racksFromLayout(plan.layout) : []}
      areas={plan ? areasFromLayout(plan.layout) : []}
      boxes={boxes}
      routes={routes}
      today={today}
    />
  );
}
