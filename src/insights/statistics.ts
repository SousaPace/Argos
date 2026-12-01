/**
 * "Resumen del periodo" of the statistics screen: the few conclusions worth reading first, derived
 * only from the Statistics object the page already has (+ how fresh the collector is). Pure and
 * deterministic: same input → same insights, same order. States what was observed, never a cause.
 * See src/insights/types.ts for the shape and the priority order.
 */
import { SHIFT_LENGTHS } from "@/history/analytics";
import type { Statistics } from "@/history/statistics";
import { formatQty } from "@/ui/format";
import { PRIORITY, sortInsights, type OperationalInsight } from "./types";

/**
 * The collector's 'estado' job writes every 60 s (STATE_EVERY_MS in scripts/collector.mts). Its
 * last success is stale after 3 of those cycles (3 min) — the same "3 missed refreshes" idea the
 * map uses — so one slow or failed cycle does not flip the screen to stale.
 */
export const COLLECTOR_CYCLE_MS = 60_000;
export const COLLECTOR_STALE_MS = 3 * COLLECTOR_CYCLE_MS;

/** At most this many insights in the summary (the panel shares a column with Turnos). */
export const MAX_INSIGHTS = 5;

export type CollectorFreshness = {
  /** Last successful 'estado' cycle (null = never recorded). */
  lastOk: Date | null;
  /** True only when lastOk is within COLLECTOR_STALE_MS of the server read time. */
  fresh: boolean;
  /** Error newer than the last success, if any. */
  lastError: string | null;
  /** Milliseconds between lastOk and the read (null without lastOk). */
  ageMs: number | null;
};

/**
 * Freshness of the collector against the SERVER's read time (never the viewer's clock against a
 * database time). A lastOk slightly after readAt (clock skew, read order) counts as fresh.
 */
export function collectorFreshness(
  health: { lastOk: Date | string | null; lastError?: string | null } | undefined,
  readAt: Date | string,
): CollectorFreshness {
  const lastOk = health?.lastOk ? new Date(health.lastOk) : null;
  const valid = lastOk && !Number.isNaN(lastOk.getTime()) ? lastOk : null;
  const ageMs = valid ? new Date(readAt).getTime() - valid.getTime() : null;
  return {
    lastOk: valid,
    fresh: ageMs !== null && ageMs <= COLLECTOR_STALE_MS,
    lastError: health?.lastError ?? null,
    ageMs,
  };
}

/** Plant calendar day "YYYY-MM-DD" of an instant. */
const plantDay = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);

/**
 * "15:01" when `at` is the same plant calendar day as `readAt`, "30 nov 15:01" otherwise (so a
 * stale time from yesterday never reads as today's).
 */
export function formatStamp(at: Date, readAt: Date | string, timeZone: string): string {
  const time = new Intl.DateTimeFormat("es-MX", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
  if (plantDay(at, timeZone) === plantDay(new Date(readAt), timeZone)) return time;
  const date = new Intl.DateTimeFormat("es-MX", { timeZone, day: "numeric", month: "short" })
    .format(at)
    .replace(/\.$/, "");
  return `${date} ${time}`;
}

/** "hace 5 min", "hace 18 h", "hace 3 días". */
export function formatAge(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} días`;
}

export type ShiftPace = {
  shift: number;
  /** Average shots per production day of the shift (null = no days). */
  perDay: number | null;
  /** perDay ÷ the shift's length in the report (8.5, 8, 7.5 h): comparable between shifts. */
  perHour: number | null;
  /** Average stoppage hours per production day (null = no days). */
  stopHoursPerDay: number | null;
};

/** Per-shift averages of the Stoppage Report grouping. No days → null, never 0. */
export function shiftPace(shifts: Statistics["shifts"]): ShiftPace[] {
  return shifts.map((x) => {
    const has = x.days > 0;
    const perDay = has ? x.shots / x.days : null;
    const length = SHIFT_LENGTHS[x.shift - 1];
    return {
      shift: x.shift,
      perDay,
      perHour: perDay !== null && length ? perDay / length : null,
      stopHoursPerDay: has ? x.stopS / 3600 / x.days : null,
    };
  });
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${formatQty(n)}`;
const pct = (x: number) => `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)} %`;
const list = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const CHANGE_PERIOD = "últimos 7 días vs sus 8 semanas";
const REPORT = "Stoppage Report de Symphony";

/** 1 · Data integrity: collector freshness and days without data in the range. */
function integrity(s: Statistics, c: CollectorFreshness, stamp: string | null): OperationalInsight[] {
  const out: OperationalInsight[] = [];
  const projections = s.today ? " Las proyecciones de hoy, mes y semana no son confiables." : "";
  if (c.lastError) {
    out.push({
      id: "integridad-recolector",
      category: "integridad",
      priority: PRIORITY.integrity,
      kind: "alert",
      severity: "critical",
      title: "Recolector con error",
      description: `${c.lastError}${c.fresh ? "" : projections}`,
      value: c.ageMs !== null ? formatAge(c.ageMs) : undefined,
      period: stamp ? `última lectura ${stamp}` : "sin lecturas",
      source: "Estado del recolector",
    });
  } else if (!c.fresh) {
    out.push({
      id: "integridad-recolector",
      category: "integridad",
      priority: PRIORITY.integrity,
      kind: "alert",
      severity: "warning",
      title: stamp ? `Recolector sin datos desde ${stamp}` : "Recolector sin datos",
      description: `Sin lecturas en más de ${COLLECTOR_STALE_MS / 60_000} min (lee cada ${COLLECTOR_CYCLE_MS / 1000} s).${projections}`,
      value: c.ageMs !== null ? formatAge(c.ageMs) : undefined,
      source: "Estado del recolector",
    });
  }

  const { daysInRange, daysWithData, unconfirmedDays, first } = s.coverage;
  const missing = Math.max(0, daysInRange - daysWithData);
  // Days of the range before the history begins (the 1-year range on a younger history).
  const beforeHistory =
    first && first > s.range.from ? Math.min(missing, daysBetween(s.range.from, first)) : 0;
  const historyNote = beforeHistory > 0 ? ` El historial empieza el ${first}.` : "";
  // Short: it sits next to the title in a narrow column ("con producción" is in the subtitle).
  const value = `${formatQty(daysWithData)} de ${formatQty(daysInRange)} días`;
  if (unconfirmedDays.length > 0) {
    const others = missing - unconfirmedDays.length;
    out.push({
      id: "integridad-cobertura",
      category: "integridad",
      priority: PRIORITY.integrity + 1,
      kind: "observation",
      severity: "warning",
      title: `${unconfirmedDays.length} ${unconfirmedDays.length === 1 ? "día vacío" : "días vacíos"} sin confirmar`,
      description: `Vino vacío el ${list(unconfirmedDays)}: no cuenta como cero ni entra a promedios hasta confirmar si hubo paro de planta.${
        others > 0
          ? ` ${others === 1 ? "Otro día" : `Otros ${formatQty(others)} días`} sin reporte guardado.${historyNote}`
          : ""
      }`,
      value,
      period: `${s.range.from} a ${s.range.to}`,
      source: REPORT,
    });
  } else if (missing > 0) {
    out.push({
      id: "integridad-cobertura",
      category: "integridad",
      priority: PRIORITY.integrity + 1,
      kind: "observation",
      severity: "info",
      title: `${formatQty(missing)} ${missing === 1 ? "día" : "días"} del periodo sin datos`,
      description: `Sin reporte guardado: promedios y tendencia usan solo los ${formatQty(daysWithData)} días con datos.${historyNote}`,
      value,
      period: `${s.range.from} a ${s.range.to}`,
      source: REPORT,
    });
  }
  return out;
}

/**
 * 2 · Comparable targets: today's and the week's PROJECTION against the plant's target. Only when
 * a target exists (> 0) and the collector is fresh (a projection from stale readings is no basis).
 */
function targets(s: Statistics, c: CollectorFreshness): OperationalInsight[] {
  if (!c.fresh || !s.today) return [];
  const out: OperationalInsight[] = [];
  const t = s.today;
  const target = t.target?.target ?? 0;
  if (t.target && target > 0) {
    const ratio = t.projected / target;
    const missed = ratio < 1;
    out.push({
      id: "meta-hoy",
      category: "meta",
      priority: missed ? PRIORITY.targetMissed : PRIORITY.positiveChange,
      kind: "estimate",
      severity: missed ? "warning" : "positive",
      title: missed ? "Proyección de hoy bajo la meta" : "Proyección de hoy alcanza la meta",
      description: `Cerraría en ~${formatQty(Math.round(t.projected))} vs meta ${formatQty(Math.round(target))} (Σ estándar/h × 24 de ${formatQty(t.target.running)} máquinas corriendo). Es una estimación, no un resultado.`,
      value: `${Math.round(ratio * 100)} % de la meta`,
      period: `hoy (${t.day})`,
      source: "Lecturas por hora + estándar de Symphony",
    });
  }
  const w = s.week;
  if (w && w.target !== null && w.target > 0) {
    const ratio = w.expected / w.target;
    const missed = ratio < 1;
    out.push({
      id: "meta-semana",
      category: "meta",
      priority: missed ? PRIORITY.targetMissed : PRIORITY.positiveChange,
      kind: "estimate",
      severity: missed ? "warning" : "positive",
      title: missed ? "Proyección de la semana bajo la meta" : "Proyección de la semana alcanza la meta",
      description: `Cerraría en ~${formatQty(Math.round(w.expected))} vs meta ${formatQty(Math.round(w.target))} (meta del día × 6). Es una estimación, no un resultado.`,
      value: `${Math.round(ratio * 100)} % de la meta`,
      period: `${w.monday} a ${w.saturday} (lun–sáb)`,
      source: "Días cerrados + proyección",
    });
  }
  return out;
}

type Change = Statistics["machineDrops"][number];
const diffOf = (m: Change) => m.recentAvg - m.baselineAvg;

/** The machines with the largest change in one direction (all tied at the extreme, by name). */
function extreme(changes: Change[], dir: -1 | 1): Change[] {
  const moved = changes.filter((m) => Math.sign(diffOf(m)) === dir);
  if (!moved.length) return [];
  const best = dir < 0 ? Math.min(...moved.map(diffOf)) : Math.max(...moved.map(diffOf));
  return moved
    .filter((m) => diffOf(m) === best)
    .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
}

/** 3 / 4 · Largest machine change and the 28-day change, each by direction. */
function changes(s: Statistics): OperationalInsight[] {
  const out: OperationalInsight[] = [];
  for (const dir of [-1, 1] as const) {
    const top = extreme(s.machineDrops, dir);
    if (!top.length) continue;
    const m = top[0];
    const d = Math.round(diffOf(m));
    const tie = top.length > 1 ? ` Mismo cambio: ${list(top.slice(1).map((x) => x.name))}.` : "";
    out.push({
      id: dir < 0 ? "maquina-caida" : "maquina-subida",
      category: "maquina",
      priority: dir < 0 ? PRIORITY.negativeChange : PRIORITY.positiveChange,
      kind: "comparison",
      severity: dir < 0 ? "negative" : "positive",
      title: `${m.name} ${dir < 0 ? "bajó" : "subió"} ${formatQty(Math.abs(d))} disparos/día`,
      description: `${
        m.recentAvg === 0
          ? `No disparó en los últimos 7 días (antes ${formatQty(Math.round(m.baselineAvg))} por día)`
          : `${formatQty(Math.round(m.recentAvg))} vs ${formatQty(Math.round(m.baselineAvg))} por día`
      }: la mayor ${dir < 0 ? "caída" : "subida"} por máquina; no indica la causa.${tie}`,
      value: `${signed(d)}/día`,
      period: CHANGE_PERIOD,
      source: REPORT,
      machineId: m.ser,
    });
  }
  const c = s.change28;
  if (c !== null && c !== 0 && Number.isFinite(c)) {
    out.push({
      id: "tendencia-28",
      category: "tendencia",
      priority: c < 0 ? PRIORITY.negativeChange : PRIORITY.positiveChange,
      kind: "comparison",
      severity: c < 0 ? "negative" : "positive",
      title: `Últimos 28 días ${c < 0 ? "abajo" : "arriba"} de los 28 previos`,
      description: `Disparos por día de producción, días cerrados con datos.`,
      value: pct(c),
      period: "últimos 28 días vs 28 previos",
      source: REPORT,
    });
  }
  return out;
}

/** 5 · Context: which shift has the highest pace per hour (shifts last 8.5, 8 and 7.5 h). */
function shiftContext(s: Statistics): OperationalInsight[] {
  const rows = shiftPace(s.shifts).filter(
    (r): r is ShiftPace & { perHour: number } => r.perHour !== null,
  );
  if (rows.length < 2) return [];
  const best = Math.max(...rows.map((r) => r.perHour));
  const top = rows.filter((r) => r.perHour === best).map((r) => r.shift);
  if (top.length === rows.length) {
    return [
      {
        id: "turnos-ritmo",
        category: "turnos",
        priority: PRIORITY.context,
        kind: "comparison",
        severity: "neutral",
        title: "Todos los turnos con el mismo ritmo por hora",
        description: `${formatQty(Math.round(best))} disparos/h cada uno; se compara por hora porque los turnos duran ${SHIFT_LENGTHS.join(", ")} h.`,
        value: `${formatQty(Math.round(best))}/h`,
        period: "periodo seleccionado",
        source: REPORT,
      },
    ];
  }
  const others = rows
    .filter((r) => r.perHour !== best)
    .map((r) => `${formatQty(Math.round(r.perHour))} (T${r.shift})`);
  return [
    {
      id: "turnos-ritmo",
      category: "turnos",
      priority: PRIORITY.context,
      kind: "comparison",
      severity: "neutral",
      title:
        top.length > 1
          ? `Turnos ${list(top.map(String))} con el mayor ritmo por hora`
          : `Turno ${top[0]} con el mayor ritmo por hora`,
      description: `${formatQty(Math.round(best))} vs ${list(others)} disparos/h. Se compara por hora porque los turnos duran ${SHIFT_LENGTHS.join(", ")} h.`,
      value: `${formatQty(Math.round(best))}/h`,
      period: "periodo seleccionado",
      source: REPORT,
    },
  ];
}

/**
 * The period summary, most important first, at most MAX_INSIGHTS. `timeZone` formats the
 * collector's last reading in plant time.
 */
export function statisticsInsights(
  s: Statistics,
  collector: CollectorFreshness,
  readAt: Date | string,
  timeZone: string,
): OperationalInsight[] {
  const stamp = collector.lastOk ? formatStamp(collector.lastOk, readAt, timeZone) : null;
  return sortInsights([
    ...integrity(s, collector, stamp),
    ...targets(s, collector),
    ...changes(s),
    ...shiftContext(s),
  ]).slice(0, MAX_INSIGHTS);
}
