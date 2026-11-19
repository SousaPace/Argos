"use client";

import { operationalAlerts, type Alert } from "@/alerts/alerts";
import { causeHeadline, type ScrapCause } from "@/symphony/scrap-cause";
import { ALERT_RULES } from "@/alerts/rules";
import { formatQty } from "@/ui/format";
import type { MachineFeed } from "@/symphony/status";

/** How many alerts the panel lists; the rest are counted and listed in the tooltip. */
const TOP = 5;

const SEVERITY = {
  critical: { label: "Crítica", box: "border-hold bg-hold-bg text-hold" },
  warning: { label: "Advertencia", box: "border-warn bg-warn-bg text-warn" },
} as const;

/**
 * "Atención operativa": an executive summary of what needs the supervisor now — counts of critical
 * alerts, warnings and machines without data, and the most important alerts (src/alerts). Clicking
 * an alert marks its machine on the map with the same ring as the machine list, so the status
 * colors are never changed.
 */
export function AttentionPanel({
  feed,
  causes,
  now,
  slotOf,
  marked,
  onMark,
}: {
  feed: MachineFeed | null;
  /** Why the scrap, by serial (only machines over 50 % this shift). */
  causes: Record<string, ScrapCause>;
  /** Time the data was read (server), so every refresh computes durations the same way. */
  now: number;
  slotOf: (ser: string) => string | undefined;
  marked: string | null;
  onMark: (slot: string) => void;
}) {
  const s = operationalAlerts(feed, now);
  const top = s.alerts.slice(0, TOP);
  const rest = s.alerts.slice(TOP);
  return (
    <section
      className="shrink-0 rounded border-2 border-ink bg-panel px-2 py-1.5"
      aria-label="Atención operativa"
    >
      <header className="mb-0.5 flex items-center gap-2">
        <h2 className="text-sm font-black">Atención operativa</h2>
        <span className="ml-auto flex gap-1 text-xs font-bold">
          <Count n={s.critical} label="críticas" box={SEVERITY.critical.box} />
          <Count n={s.warning} label="advertencias" box={SEVERITY.warning.box} />
          <Count
            n={s.feedDown ? "todas" : s.noData}
            label="sin datos"
            box="border-ink-3 bg-canvas text-ink-3"
            title="Máquinas que producían y Symphony dejó de reportar (Offline). Las apagadas desde antes y DCM 32/33/36 (no están en Symphony) no cuentan."
          />
        </span>
      </header>
      {s.feedDown ? (
        <p className="rounded border border-hold bg-hold-bg px-2 py-1 text-xs font-bold text-hold">
          Symphony no responde: no hay datos de máquinas. No es un paro de planta.
        </p>
      ) : top.length === 0 ? (
        <p className="rounded bg-ok-bg px-2 py-1 text-xs font-bold text-ok">
          ✓ Sin alertas activas
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {top.map((a) => (
            <AlertRow
              key={a.key}
              a={a}
              cause={a.kind === "scrap" ? causes[a.ser] : undefined}
              slot={slotOf(a.ser)}
              marked={marked}
              onMark={onMark}
            />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <p
          className="mt-0.5 truncate text-xs text-ink-3"
          title={rest
            .map((a) => `${SEVERITY[a.severity].label}: ${a.name} · ${a.title} · ${a.detail}`)
            .join("\n")}
        >
          y {rest.length} más: {rest.map((a) => a.name).join(", ")}
        </p>
      )}
    </section>
  );
}

function Count({
  n,
  label,
  box,
  title,
}: {
  n: number | string;
  label: string;
  box: string;
  title?: string;
}) {
  const zero = n === 0;
  return (
    <span
      className={`rounded border px-1.5 tabular-nums ${zero ? "border-line bg-canvas text-ink-3" : box}`}
      title={title}
    >
      {n} {label}
    </span>
  );
}

function AlertRow({
  a,
  cause,
  slot,
  marked,
  onMark,
}: {
  a: Alert;
  /** Why the scrap (scrap alerts over 50 % only). */
  cause?: ScrapCause;
  slot: string | undefined;
  marked: string | null;
  onMark: (slot: string) => void;
}) {
  const sev = SEVERITY[a.severity];
  const isMarked = !!slot && marked === slot;
  const rule =
    a.kind === "scrap"
      ? `Regla: ≥ ${Math.round(ALERT_RULES.scrap.rate * 100)} % del turno desde ${ALERT_RULES.scrap.minShots} tiros; crítica si está claramente arriba de su normal (95 % de confianza).`
      : a.kind === "stop"
        ? `Regla: sin disparar ≥ ${ALERT_RULES.stop.warnMinutes} min (advertencia) / ≥ ${ALERT_RULES.stop.criticalMinutes} min (crítica), p90 / p99 de los paros de 90 días.`
        : "Regla: Offline en Symphony después de producir en las últimas 3 h.";
  return (
    <li>
      <button
        type="button"
        disabled={!slot}
        aria-pressed={isMarked}
        onClick={() => slot && onMark(slot)}
        title={`${sev.label} · ${a.name}: ${a.title} · ${a.detail}${a.impact ? ` · ~${formatQty(a.impact)} tiros afectados` : ""}\n${rule}${
          slot
            ? `\n${isMarked ? "Clic para quitar la marca del mapa" : "Clic para señalarla en el mapa"}`
            : "\nNo está en el mapa"
        }`}
        className={`grid w-full grid-cols-[auto_auto_1fr] items-center gap-2 rounded border px-1.5 py-px text-left text-xs ${
          isMarked ? "border-ink bg-ink text-white" : `${sev.box} enabled:hover:brightness-95`
        }`}
      >
        <span className="font-black uppercase">{a.severity === "critical" ? "!!" : "!"}</span>
        <span className="font-black">
          {a.name}
          {!slot && <span className="font-normal"> (fuera del mapa)</span>}
        </span>
        <span className={`truncate ${isMarked ? "" : "text-ink"}`}>
          <b>{a.title}</b>
          {cause && <b> · {causeHeadline(cause)}</b>} · {a.detail}
        </span>
      </button>
    </li>
  );
}
