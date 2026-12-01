import { atlasDb } from "@/atlas/db";
import { allowedLabel, can } from "@/auth/permissions";
import { currentUser } from "@/auth/session";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { plantToday, weekOf } from "@/planner/calendar";
import { PLANNER_MACHINES } from "@/planner/machines";
import { rateTables } from "@/planner/schedule";
import { latestSnapshot, listMachineRates, listMolds, listOrders } from "@/planner/store";
import { weekRuns } from "@/planner/week-runs";
import { Header } from "@/ui/header";
import { Banner } from "@/ui/kit";
import { Lock } from "lucide-react";
import { PlannerView } from "./planner-view";

/**
 * Machine planner: what to make, on which machine, for when; dates from each mold's rate
 * (shots/h × cavities). ?semana=YYYY-MM-DD picks the week shown (any day of it).
 */
export const metadata = { title: "Planeador · Argos" };
export const dynamic = "force-dynamic";

export default async function PlannerPage({ searchParams }: PageProps<"/planeador">) {
  const { semana } = await searchParams;
  const now = new Date();
  const today = plantToday(PLANT_TIME_ZONE, now);
  // the recommended plan starts at the next whole hour of the plant (23:xx → 23:00, never tomorrow)
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: PLANT_TIME_ZONE,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  const nowTime = `${String(Math.min(23, hour + 1)).padStart(2, "0")}:00`;
  const asked = typeof semana === "string" && /^\d{4}-\d{2}-\d{2}$/.test(semana) ? semana : today;
  const user = await currentUser();
  const [molds, machineRates, orders, parts, previous] = await Promise.all([
    listMolds(historyDb()),
    listMachineRates(historyDb()),
    listOrders(historyDb()),
    atlasDb()
      .query<{ part_number: string; description: string | null }>(
        "select part_number, description from product where active order by part_number",
      )
      .then((r) => r.rows.map((x) => ({ partNumber: x.part_number, description: x.description }))),
    // the schedule before the last recommended plan, if it was not put back yet
    latestSnapshot(historyDb()),
  ]);
  // what each machine ran that week (the history of the monitoring service), as completed runs
  const monday = weekOf(asked);
  const runs = await weekRuns(
    historyDb(),
    monday,
    rateTables(molds, machineRates),
    PLANT_TIME_ZONE,
  );
  return (
    <>
      <Header active="/planeador" />
      {!can(user?.role, "planner.edit") && (
        <div className="px-3 pt-3">
          <Banner tone="info" icon={Lock} compact>
            <b className="font-semibold">Solo consulta:</b> para cambiar el programa entra con un
            usuario {allowedLabel("planner.edit")}.
          </Banner>
        </div>
      )}
      <PlannerView
        machines={PLANNER_MACHINES}
        molds={molds}
        machineRates={machineRates}
        orders={orders}
        parts={parts}
        today={today}
        monday={monday}
        runs={runs}
        nowTime={nowTime}
        timeZone={PLANT_TIME_ZONE}
        now={now.getTime()}
        previous={
          previous && {
            ...previous,
            takenAtLabel: new Intl.DateTimeFormat("es-MX", {
              timeZone: PLANT_TIME_ZONE,
              weekday: "short",
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).format(new Date(previous.takenAt)),
          }
        }
      />
    </>
  );
}
