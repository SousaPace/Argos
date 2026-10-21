/**
 * MIRROR of Atlas's rules (src/domain/load/status.ts → displayStatus, src/domain/ids.ts →
 * displayLoadCode). Atlas is the source of truth: if Atlas changes them, change them here too.
 * Kept as a copy on purpose: the projects don't share code yet.
 */
export type DisplayStatus = "OK" | "HOLD" | "BLOCKED" | "REWORK" | "WAITING";

export type StatusInput = {
  workflowState: string;
  qualityState: string;
  inventoryState: string;
  onHold: boolean;
  pendingDiscrepancy: boolean;
};

/** Same precedence as Atlas, restricted to loads still in production (the only ones on the map). */
export function displayStatus(s: StatusInput): DisplayStatus {
  if (s.onHold) return "HOLD";
  if (s.pendingDiscrepancy) return "BLOCKED";
  if (s.qualityState === "REWORK") return "REWORK";
  if (s.workflowState === "WAITING") return "WAITING";
  return "OK";
}

export const STATUS_LABELS: Record<DisplayStatus, string> = {
  OK: "OK",
  HOLD: "HOLD",
  BLOCKED: "BLOQUEADA",
  REWORK: "RETRABAJO",
  WAITING: "EN ESPERA",
};

export function displayLoadCode(code: string, revision: number): string {
  return revision > 0 ? `${code}-m${revision}` : code;
}
