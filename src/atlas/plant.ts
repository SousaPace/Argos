import type { DisplayStatus } from "./status";

/**
 * What the plant map shows. A load's position is the process of its CURRENT STEP in Atlas, as
 * last recorded by a scan (CC seal / forklift move): there is no live tracking between scans.
 * Pure types + helpers, safe to import from client components.
 */
export type PlantStep = {
  position: number;
  processCode: string;
  processName: string;
  status: "PENDING" | "IN_PROCESS" | "COMPLETED" | "SKIPPED";
  kind: "NORMAL" | "REWORK";
};

export type PlantLoad = {
  code: string;
  display: string;
  partNumber: string;
  quantity: number;
  status: DisplayStatus;
  /** Step done, waiting for the forklift (Atlas BR-22). */
  waitingMove: boolean;
  /** When it reached the current step (null = unknown, e.g. first step before any move). */
  arrivedAt: string | null;
  currentPosition: number;
  currentProcessCode: string;
  currentProcessName: string;
  steps: PlantStep[];
};

export type PlantMap = {
  loads: PlantLoad[];
  /** Loads off this floor plan (pre-almacén / almacén have no zone on the render). */
  offFloor: { stage: "PRE_WAREHOUSE" | "WAREHOUSE"; loads: number; pieces: number }[];
  /** Every process code in Atlas, for the provisional process → machine placement. */
  processCodes: string[];
  /**
   * Frozen routes (process codes in order, skipped steps left out) of the most recent loads. The
   * forklift animation replays them; it never changes anything in Atlas or on the map.
   */
  replayRoutes: { code: string; display: string; processCodes: string[] }[];
  generatedAt: string;
};

/** The step a load goes to next, or null when the route is finished (next is pre-almacén). */
export function nextStep(load: PlantLoad): PlantStep | null {
  return (
    load.steps.find((s) => s.position > load.currentPosition && s.status === "PENDING") ?? null
  );
}
