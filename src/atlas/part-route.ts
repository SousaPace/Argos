/**
 * A product's CURRENT master route in Atlas (product_route_version.is_current), looked up by the
 * part number the die cast screen reports for a machine. Match is exact (trimmed): the real Atlas
 * catalog uses the same part numbers as Symphony (checked 2026-10-27 against
 * data/source/bd_inicial_trazabilidad.xlsx). Pure types: client-safe.
 */
export type PartRouteStep = {
  sequence: number;
  processCode: string;
  /** null = unknown in the Atlas catalog (DATA REVIEW). */
  processName: string | null;
  /** null = unknown in the Atlas catalog. */
  department: number | null;
  requiresQualitySeal: boolean;
  stepClass: "OPERATIONAL" | "SYSTEM" | "REVIEW_REQUIRED";
};

/** One ERP routing of a part (STANDARD, ALTERNATE…), as its own list of steps. */
export type PartRouting = { code: string; steps: PartRouteStep[] };

export type PartRoute = {
  partNumber: string;
  description: string | null;
  /** null = the product exists in Atlas but has no current route version. */
  version: number | null;
  /** The route exactly as Atlas has it (other screens refer to these sequences). */
  steps: PartRouteStep[];
  /**
   * When the ERP has more than one routing for the part, each one apart (STANDARD first): Atlas
   * merged them into `steps` (see src/atlas/routings.ts). Absent = a single routing.
   */
  routings?: PartRouting[];
};

/** Part number → its route; a part number missing from the map is not in the Atlas catalog. */
export type PartRoutes = Record<string, PartRoute>;

export function partKey(part: string | null): string | null {
  const key = part?.trim();
  return key ? key : null;
}
