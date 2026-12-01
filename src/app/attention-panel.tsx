"use client";

import { ChevronDown, ChevronUp, CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { Alert, AlertSummary } from "@/alerts/alerts";
import { causeHeadline, type ScrapCause } from "@/symphony/scrap-cause";
import { ALERT_RULES } from "@/alerts/rules";
import { formatQty } from "@/ui/format";
import { Banner, Panel } from "@/ui/kit";

/** How many alerts the panel lists folded; "Ver todas" unfolds the rest in place (map stays). */
const TOP = 5;

/** Soft background + 3px left edge + icon, as the kit's Banner (rows here are buttons). */
const SEVERITY = {
  critical: {
    label: "Crítica",
    icon: CircleAlert,
    row: "bg-hold-bg text-hold border-l-edge-critical",
    count: "text-hold",
  },
  warning: {
    label: "Advertencia",
    icon: TriangleAlert,
    row: "bg-warn-bg text-warn border-l-edge-warning",
    count: "text-warn",
  },
} as const;

/**
 * "Atención operativa": an executive summary of what needs the supervisor now — counts of critical
 * alerts, warnings and machines without data, and the most important alerts (src/alerts). Clicking
 * an alert marks its machine on the map with the same ring as the machine list, so the status
 * colors are never changed. Alerts are conditions, not tasks: there is no "resolve" or "dismiss";
 * an alert leaves the list only when the data no longer meets its rule.
 */
export function AttentionPanel({
  summary: s,
  causes,
  slotOf,
  marked,
  onMark,
}: {
  /** operationalAlerts() of the current feed, computed once by the map for every view of it. */
  summary: AlertSummary;
  /** Why the scrap, by serial (only machines over 50 % this shift). */
  causes: Record<string, ScrapCause>;
  slotOf: (ser: string) => string | undefined;
  marked: string | null;
  onMark: (slot: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? s.alerts : s.alerts.slice(0, TOP);
  const rest = s.alerts.length - TOP;
  return (
    <Panel
      dense
      className="shrink-0"
      title="Atención operativa"
      actions={
        <span className="tabular flex items-center gap-1 text-xs whitespace-nowrap text-ink-3">
          <Count n={s.critical} label="críticas" ink={SEVERITY.critical.count} />
          <span aria-hidden>·</span>
          <Count n={s.warning} label="advertencias" ink={SEVERITY.warning.count} />
          <span aria-hidden>·</span>
          <Count
            n={s.feedDown ? "todas" : s.noData}
            label="sin datos"
            ink="text-ink"
            title="Máquinas que producían y Symphony dejó de reportar (Offline). Las apagadas desde antes y DCM 32/33/36 (no están en Symphony) no cuentan."
          />
        </span>
      }
      bodyClassName="px-3 pb-1.5"
    >
      {s.feedDown ? (
        <Banner tone="critical" compact>
          <b>Symphony no responde:</b> no hay datos de máquinas. No es un paro de planta.
        </Banner>
      ) : shown.length === 0 ? (
        <Banner tone="success" icon={CircleCheck} compact>
          Sin alertas activas
        </Banner>
      ) : (
        <ul
          id="attention-list"
          className={`flex flex-col gap-0.5 ${expanded ? "max-h-[45dvh] relative overflow-y-auto pr-0.5" : ""}`}
        >
          {shown.map((a) => (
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
      {rest > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="attention-list"
          onClick={() => setExpanded((v) => !v)}
          className="mt-0.5 flex w-full items-center gap-1 rounded-badge px-1 text-left text-xs text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink"
        >
          {expanded ? (
            <>
              <ChevronUp size={13} aria-hidden className="shrink-0" />
              Ver solo las {TOP} más importantes
            </>
          ) : (
            <>
              <ChevronDown size={13} aria-hidden className="shrink-0" />
              <span className="shrink-0 font-semibold text-ink">Ver todas ({s.alerts.length})</span>
              <span className="truncate">
                · {s.alerts
                  .slice(TOP)
                  .map((a) => a.name)
                  .join(", ")}
              </span>
            </>
          )}
        </button>
      )}
    </Panel>
  );
}

function Count({
  n,
  label,
  ink,
  title,
}: {
  n: number | string;
  label: string;
  /** Text color of the number when it is not zero. */
  ink: string;
  title?: string;
}) {
  return (
    <span title={title}>
      <b className={n === 0 ? "font-semibold text-ink-3" : `font-bold ${ink}`}>{n}</b> {label}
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
  const Icon = sev.icon;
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
        className={`grid w-full grid-cols-[auto_3.75rem_minmax(0,1fr)] items-center gap-1.5 rounded-r-control border-l-[3px] px-1.5 py-0.5 text-left text-xs transition-colors duration-150 enabled:hover:brightness-[.97] ${sev.row} ${
          isMarked ? "ring-2 ring-accent ring-inset" : ""
        }`}
      >
        <Icon size={14} role="img" aria-label={sev.label} className="shrink-0" />
        <span
          className="truncate font-bold whitespace-nowrap text-ink"
          title={slot ? undefined : `${a.name} no está en el mapa`}
        >
          {a.name}
          {!slot && <span className="font-normal text-ink-3">*</span>}
        </span>
        <span className="tabular truncate text-ink">
          <b className={`font-semibold ${sev.count}`}>{a.title}</b>
          {cause && <b className="font-semibold"> · {causeHeadline(cause)}</b>}
          <span className="text-ink-3"> · {a.detail}</span>
        </span>
      </button>
    </li>
  );
}
