import type { Pool } from "pg";
import { addDays } from "./calendar";
import { SER_TO_MACHINE } from "./machines";
import { buildRuns, type Run } from "./runs";
import type { RateTables } from "./schedule";
import { machineHistory } from "./store";

/** Plant wall-clock ms of now (see calendar.ts). */
export function plantNowWall(timeZone: string, now = new Date()): number {
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  })
    .format(now)
    .replace(" ", "T");
  return Date.parse(`${local}Z`);
}

/** What each machine ran in the week that starts on `monday` (completed or still running). */
export async function weekRuns(
  db: Pool,
  monday: string,
  tables: RateTables,
  timeZone: string,
): Promise<Run[]> {
  const history = await machineHistory(db, monday, addDays(monday, 7), timeZone, SER_TO_MACHINE);
  return buildRuns(
    history.hours,
    history.intervals,
    (die, machine) =>
      tables.machineRates.get(`${die}|${machine}`)?.cavities ??
      tables.molds.get(die)?.cavities ??
      null,
    plantNowWall(timeZone),
  );
}
