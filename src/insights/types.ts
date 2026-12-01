/**
 * Operational insights (Argos 2.0, 2026-12-01): short, deterministic conclusions derived from data
 * the screens already have. Rules live in pure modules next to this file (one per screen), never in
 * the components, so every insight is reproducible and unit-tested. No AI, no external service, no
 * invented causes: an insight states what was observed and on what basis. Pure: client-safe.
 *
 * Not the map's operational alerts (src/alerts): those are live conditions of a machine; insights
 * summarize a period.
 */

/**
 * What kind of statement it is. An observation or comparison is never an operational fault by
 * itself; an estimate (projection) is never a confirmed result.
 */
export type InsightKind = "observation" | "comparison" | "estimate" | "alert";

/**
 * How it is drawn. `critical` / `warning` only when an existing rule backs it (data integrity,
 * a comparable target missed); `positive` / `negative` = direction of a change, not its gravity.
 */
export type InsightSeverity = "neutral" | "info" | "positive" | "negative" | "warning" | "critical";

export type OperationalInsight = {
  /** Stable identity, so the list does not reorder or flicker between refreshes. */
  id: string;
  /** Group, e.g. "integridad", "meta", "tendencia", "maquina", "turnos". */
  category: string;
  /** Lower = shown first. See PRIORITY. */
  priority: number;
  kind: InsightKind;
  severity: InsightSeverity;
  title: string;
  description: string;
  /** The value that backs it, already formatted (e.g. "+23.2 %", "719 disparos/día"). */
  value?: string;
  /** Period it refers to, e.g. "últimos 28 días vs 28 previos". */
  period?: string;
  /** Metric or source it comes from, e.g. "Stoppage Report de Symphony". */
  source?: string;
  machineId?: string;
};

/** Order of the master prompt (§11.6): integrity first, context last. */
export const PRIORITY = {
  integrity: 10,
  targetMissed: 20,
  negativeChange: 30,
  positiveChange: 40,
  context: 50,
} as const;

/** Most important first, stable on ties (by id). */
export function sortInsights(list: OperationalInsight[]): OperationalInsight[] {
  return [...list].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
}
