import "server-only";
import type { Pool } from "pg";
import type { PartRoute, PartRouteStep, PartRoutes } from "./part-route";
import { splitRoutings } from "./routings";
import { readErpRoutings } from "./routings-file";

type RouteRow = {
  part_number: string;
  description: string | null;
  version: number | null;
  steps: PartRouteStep[] | null;
};

/** Current route of each part number found in Atlas (read-only). Unknown part numbers are left out. */
export async function getPartRoutes(db: Pool, partNumbers: string[]): Promise<PartRoutes> {
  if (partNumbers.length === 0) return {};
  const { rows } = await db.query<RouteRow>(
    `
    SELECT p.part_number, p.description, v.version,
           (SELECT json_agg(json_build_object(
                     'sequence', s.sequence, 'processCode', pr.code, 'processName', pr.name,
                     'department', pr.department,
                     'requiresQualitySeal', s.requires_quality_seal, 'stepClass', s.step_class
                   ) ORDER BY s.sequence)
              FROM product_route_step s JOIN process pr ON pr.id = s.process_id
             WHERE s.route_version_id = v.id) AS steps
    FROM product p
    LEFT JOIN product_route_version v ON v.product_id = p.id AND v.is_current
    WHERE p.part_number = ANY($1::text[])`,
    [partNumbers],
  );
  // parts whose ERP routings Atlas merged into one route: each routing apart
  const erp = await readErpRoutings();
  return Object.fromEntries(
    rows.map((r): [string, PartRoute] => {
      const steps = r.steps ?? [];
      const routings = erp[r.part_number];
      return [
        r.part_number,
        {
          partNumber: r.part_number,
          description: r.description,
          version: r.version,
          steps,
          ...(routings && steps.length ? { routings: splitRoutings(steps, routings) } : {}),
        },
      ];
    }),
  );
}
