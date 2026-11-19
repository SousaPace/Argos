import { atlasDb } from "@/atlas/db";
import { getPartRoutes } from "@/atlas/part-route-query";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { warehouseWorkbook } from "@/warehouse/export-xlsx";
import { areasFromLayout, racksFromLayout } from "@/warehouse/racks";
import { listBoxes } from "@/warehouse/store";

/** The warehouse boxes captured on /almacen as Excel (FG and WIP on separate sheets). */
export const dynamic = "force-dynamic";

export async function GET() {
  const [plan, boxes] = await Promise.all([
    getOfficialPlan(),
    listBoxes(historyDb()),
  ]);
  const parts = [
    ...new Set(boxes.map((b) => b.partNumber).filter((p): p is string => !!p)),
  ];
  const routes = parts.length ? await getPartRoutes(atlasDb(), parts) : {};
  const generatedAt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: PLANT_TIME_ZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date());
  const body = await warehouseWorkbook({
    racks: plan ? racksFromLayout(plan.layout) : [],
    areas: plan ? areasFromLayout(plan.layout) : [],
    boxes,
    routes,
    generatedAt,
  });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="almacen-${generatedAt.slice(0, 10)}.xlsx"`,
    },
  });
}
