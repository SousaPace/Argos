/**
 * Who can change what in Argos (decided 2026-11-30). Viewing needs no login: map, production,
 * history, statistics, planner and exports stay open. Roles are Atlas's (app_user.role).
 * The planner role (PLANNER) was added to Atlas on 2026-11-30 at the plant's request.
 */
export const PERMISSIONS = {
  "warehouse.edit": ["WAREHOUSE", "ADMIN"], // /almacen: add, correct and delete boxes
  "planner.edit": ["PLANNER", "ADMIN"], // /planeador: import the ERP, orders, molds, arrange, sync
  "layout.edit": ["ADMIN"], // /editor: the official plant plan
} as const satisfies Record<string, readonly string[]>;

export type Action = keyof typeof PERMISSIONS;

export const ACTION_LABELS: Record<Action, string> = {
  "warehouse.edit": "capturar en el almacén FG",
  "planner.edit": "cambiar el planeador",
  "layout.edit": "editar el plano",
};

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  ADMIN_READONLY: "Admin (solo lectura)",
  CYCLE_COUNTER: "Cycle Counter",
  QUALITY: "Calidad",
  FORKLIFT: "Montacargas",
  WAREHOUSE: "Almacén",
  RCV: "RCV",
  PLANNER: "Planeador",
};

export function can(role: string | null | undefined, action: Action): boolean {
  return !!role && (PERMISSIONS[action] as readonly string[]).includes(role);
}

export function allowedLabel(action: Action): string {
  return PERMISSIONS[action].map((r) => ROLE_LABELS[r] ?? r).join(" o ");
}
