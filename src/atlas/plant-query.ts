import "server-only";
import type { Pool } from "pg";
import type { PlantLoad, PlantMap, PlantStep } from "./plant";
import { displayLoadCode, displayStatus } from "./status";

/** Loads that still exist on the floor in Atlas (same "live" rule as Atlas's admin screens). */
const LIVE = `l.workflow_state NOT IN ('DEPLETED', 'CLOSED')`;

type LoadRow = {
  code: string;
  revision: number;
  quantity: number;
  workflow_state: string;
  quality_state: string;
  inventory_state: string;
  current_step_id: string;
  part_number: string;
  on_hold: boolean;
  blocked: boolean;
  steps: (Omit<PlantStep, "position"> & { id: string; position: number; arrivedAt: string | null })[];
};

/** How many recent loads the forklift animation replays. */
const REPLAY_LOADS = 10;

export async function getPlantMap(db: Pool, now = new Date()): Promise<PlantMap> {
  const [rows, stages, processes, replay] = await Promise.all([
    db.query<LoadRow>(`
      SELECT l.code, l.revision, l.quantity, l.workflow_state, l.quality_state, l.inventory_state,
             l.current_step_id, p.part_number,
             EXISTS (SELECT 1 FROM hold h WHERE h.load_id = l.id AND h.released_at IS NULL) AS on_hold,
             EXISTS (SELECT 1 FROM quantity_discrepancy d
                     WHERE d.load_id = l.id AND d.status = 'PENDING') AS blocked,
             json_agg(json_build_object(
               'id', s.id, 'position', s.position,
               'processCode', s.process_code_snapshot, 'processName', s.process_name_snapshot,
               'status', s.status, 'kind', s.kind, 'arrivedAt', s.arrived_at
             ) ORDER BY s.position) AS steps
      FROM load l
      JOIN product p ON p.id = l.product_id
      JOIN load_route_step s ON s.load_id = l.id
      WHERE ${LIVE} AND l.inventory_state = 'PRODUCTION' AND l.current_step_id IS NOT NULL
      GROUP BY l.id, p.part_number
      ORDER BY l.code`),
    db.query<{ stage: "PRE_WAREHOUSE" | "WAREHOUSE"; loads: number; pieces: number }>(`
      SELECT l.inventory_state AS stage, count(*)::int AS loads, coalesce(sum(l.quantity), 0)::int AS pieces
      FROM load l
      WHERE ${LIVE} AND l.inventory_state IN ('PRE_WAREHOUSE', 'WAREHOUSE')
      GROUP BY l.inventory_state`),
    db.query<{ code: string }>(`SELECT code FROM process`),
    db.query<{ code: string; revision: number; route: string[] }>(
      `
      SELECT l.code, l.revision,
             array_agg(s.process_code_snapshot ORDER BY s.position)
               FILTER (WHERE s.status <> 'SKIPPED') AS route
      FROM load l
      JOIN load_route_step s ON s.load_id = l.id
      WHERE l.workflow_state <> 'DEPLETED'
      GROUP BY l.id
      ORDER BY l.created_at DESC
      LIMIT $1`,
      [REPLAY_LOADS],
    ),
  ]);

  const loads = rows.rows.flatMap((l): PlantLoad[] => {
    const current = l.steps.find((s) => s.id === l.current_step_id);
    if (!current) return [];
    return [
      {
        code: l.code,
        display: displayLoadCode(l.code, l.revision),
        partNumber: l.part_number,
        quantity: l.quantity,
        status: displayStatus({
          workflowState: l.workflow_state,
          qualityState: l.quality_state,
          inventoryState: l.inventory_state,
          onHold: l.on_hold,
          pendingDiscrepancy: l.blocked,
        }),
        waitingMove: l.workflow_state === "WAITING",
        arrivedAt: current.arrivedAt ? new Date(current.arrivedAt).toISOString() : null,
        currentPosition: current.position,
        currentProcessCode: current.processCode,
        currentProcessName: current.processName,
        steps: l.steps.map((s) => ({
          position: s.position,
          processCode: s.processCode,
          processName: s.processName,
          status: s.status,
          kind: s.kind,
        })),
      },
    ];
  });

  const offFloor = (["PRE_WAREHOUSE", "WAREHOUSE"] as const).map((stage) => {
    const g = stages.rows.find((s) => s.stage === stage);
    return { stage, loads: g?.loads ?? 0, pieces: g?.pieces ?? 0 };
  });

  const replayRoutes = replay.rows
    .filter((r) => r.route?.length)
    .map((r) => ({
      code: r.code,
      display: displayLoadCode(r.code, r.revision),
      processCodes: r.route,
    }));

  // Snapshots can name a process no longer in the catalog: it still needs a place on the map.
  const processCodes = [
    ...new Set([
      ...processes.rows.map((p) => p.code),
      ...loads.flatMap((l) => l.steps.map((s) => s.processCode)),
      ...replayRoutes.flatMap((r) => r.processCodes),
    ]),
  ];

  return { loads, offFloor, processCodes, replayRoutes, generatedAt: now.toISOString() };
}
