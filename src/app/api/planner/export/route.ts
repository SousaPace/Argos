import type { NextRequest } from "next/server";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { plantToday, weekOf } from "@/planner/calendar";
import { plannerWorkbook } from "@/planner/export-xlsx";
import { PLANNER_MACHINES } from "@/planner/machines";
import { planAll, rateTables } from "@/planner/schedule";
import { listMachineRates, listMolds, listOrders } from "@/planner/store";
import { weekRuns } from "@/planner/week-runs";

/** The plan as Excel. ?semana=YYYY-MM-DD picks the week of the per-day sheet. */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const today = plantToday(PLANT_TIME_ZONE);
  const asked = request.nextUrl.searchParams.get("semana") ?? "";
  const monday = weekOf(/^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today);
  const [molds, machineRates, orders] = await Promise.all([
    listMolds(historyDb()),
    listMachineRates(historyDb()),
    listOrders(historyDb()),
  ]);
  const tables = rateTables(molds, machineRates);
  const plans = planAll(orders, tables, today);
  const runs = await weekRuns(historyDb(), monday, tables, PLANT_TIME_ZONE);
  const body = await plannerWorkbook({
    plans,
    machines: PLANNER_MACHINES,
    unassigned: orders.filter((o) => !o.machine),
    molds,
    machineRates,
    monday,
    today,
    runs,
  });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="planeador-${monday}.xlsx"`,
    },
  });
}
