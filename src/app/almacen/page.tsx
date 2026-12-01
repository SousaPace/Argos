import { atlasDb } from "@/atlas/db";
import { requirePage } from "@/auth/gate";
import { getPartRoutes } from "@/atlas/part-route-query";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { areasFromLayout, racksFromLayout } from "@/warehouse/racks";
import { listBoxes } from "@/warehouse/store";
import { WarehouseCapture } from "./warehouse-capture";

/**
 * Capture of the boxes already in the finished goods warehouse (racks A/B … M). Not in the
 * navigation: open /almacen directly. Since 2026-11-30 it asks for an Atlas user with the Almacén
 * or Admin role (the key dropped on 2026-11-04 is not back: the login replaces it).
 */
export const metadata = { title: "Almacén FG · captura · Argos" };
export const dynamic = "force-dynamic";

export default async function WarehousePage() {
  await requirePage("warehouse.edit", "/almacen");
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
