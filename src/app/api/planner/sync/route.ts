import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { plantToday } from "@/planner/calendar";
import { syncFromSymphony } from "@/planner/symphony";
import { denied } from "@/auth/session";

/** Reads the die mounted on every machine, with its cavities and rate, from Symphony (read-only). */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST() {
  const no = await denied("planner.edit");
  if (no) return no;
  try {
    return Response.json(await syncFromSymphony(historyDb(), plantToday(PLANT_TIME_ZONE)));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
