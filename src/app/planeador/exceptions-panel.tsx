"use client";

import { useState } from "react";
import {
  EXCEPTION_KINDS,
  type ExceptionKind,
  type ExceptionSummary,
  type PlannerException,
} from "@/planner/exceptions";
import { fmtDay, fmtInt, fmtRate, fmtWhen } from "@/planner/format";
import { URGENCY_LABEL } from "@/planner/schedule";
import { segItem, segmented, table } from "@/ui/kit";
import { ChevronDown, ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { btnSmall, URGENCY_TONE } from "./styles";

/** Name of each category, as a count ("40 sin rate") and as the row's label. */
const KIND_LABEL: Record<ExceptionKind, { count: string; row: string }> = {
  sinRate: { count: "sin rate", row: "Sin rate" },
  bloqueada: { count: "bloqueadas", row: "Bloqueada" },
  tarde: { count: "tarde", row: "Tarde" },
  sinMaquina: { count: "sin máquina", row: "Sin máquina" },
};
/** Text color of a category with something in it: lateness is critical, the rest a warning. */
const KIND_TEXT: Record<ExceptionKind, string> = {
  sinRate: "text-warn",
  bloqueada: "text-warn",
  tarde: "text-hold",
  sinMaquina: "text-warn",
};

export const EXCEPTIONS_PANEL_ID = "planner-exceptions";

/**
 * Toolbar summary of the program's exceptions: one count per category (they overlap, so they are
 * never added up) and the button that opens the detail below the toolbar.
 */
export function ExceptionIndicator({
  summary,
  open,
  onToggle,
}: {
  summary: ExceptionSummary;
  open: boolean;
  onToggle: () => void;
}) {
  const { counts, noDates } = summary;
  const any = EXCEPTION_KINDS.some((k) => counts[k] > 0);
  if (!any)
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-ok">
        <CircleCheck size={14} aria-hidden />
        Sin excepciones: ninguna orden sin rate, bloqueada, tarde ni sin máquina
      </span>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-r-control border-l-[3px] border-l-edge-warning bg-warn-bg py-0.5 pr-1 pl-2 text-xs text-ink">
      <TriangleAlert size={14} aria-hidden className="text-warn" />
      <b className={`tabular font-semibold ${noDates ? "text-warn" : "text-ink-3"}`}>
        {fmtInt(noDates)} órdenes sin fecha
      </b>
      {EXCEPTION_KINDS.map((k) => (
        <span key={k} className="tabular whitespace-nowrap">
          <span aria-hidden className="text-ink-3">
            ·{" "}
          </span>
          <b className={`font-semibold ${counts[k] ? KIND_TEXT[k] : "text-ink-3"}`}>
            {fmtInt(counts[k])} {KIND_LABEL[k].count}
          </b>
        </span>
      ))}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={EXCEPTIONS_PANEL_ID}
        className={`${btnSmall} ml-1`}
      >
        {open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
        {open ? "Ocultar detalle" : "Ver detalle"}
      </button>
    </span>
  );
}

/**
 * The exceptions one by one, filterable by category. Read-only: the only action takes the user to
 * the mold in "Moldes y rates" (no edits from here, so view-only users can open it too).
 */
export function ExceptionDetail({
  summary,
  onShowMold,
}: {
  summary: ExceptionSummary;
  onShowMold: (dieId: string) => void;
}) {
  const [kind, setKind] = useState<ExceptionKind | "todas">("todas");
  const rows = kind === "todas" ? summary.rows : summary.rows.filter((r) => r.kind === kind);
  const chip = (k: ExceptionKind | "todas", label: string, n: number) => (
    <button
      key={k}
      type="button"
      aria-pressed={kind === k}
      onClick={() => setKind(k)}
      className={segItem(kind === k)}
    >
      {label} <span className="tabular">({fmtInt(n)})</span>
    </button>
  );
  return (
    <section
      id={EXCEPTIONS_PANEL_ID}
      aria-label="Detalle de excepciones del programa"
      className="flex flex-col gap-2 rounded-control border border-line bg-canvas p-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div role="group" aria-label="Filtrar excepciones" className={segmented}>
          {chip("todas", "Todas", summary.rows.length)}
          {EXCEPTION_KINDS.map((k) => chip(k, KIND_LABEL[k].row, summary.counts[k]))}
        </div>
        <p className="text-xs text-ink-3">
          Una orden puede estar en más de una categoría. «Bloqueada» = tiene rate, pero va después
          de una orden sin rate en su máquina y no se sabe cuándo empieza.
        </p>
      </div>
      <div className="max-h-80 relative overflow-auto rounded-control border border-line bg-panel">
        <table className={table.table}>
          <thead className={table.thead}>
            <tr>
              <th className={table.th}>Categoría</th>
              <th className={table.th}>#</th>
              <th className={table.th}>Número de parte</th>
              <th className={table.th}>Molde</th>
              <th className={table.thNum}>Cantidad</th>
              <th className={table.th}>Máquina</th>
              <th className={table.th}>Se necesita</th>
              <th className={table.th}>Urgencia</th>
              <th className={table.th}>Motivo</th>
              <th className={table.th}>
                <span className="sr-only">Ir</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <ExceptionRow key={`${r.kind}-${r.order.id}`} r={r} onShowMold={onShowMold} />
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className="px-2 py-3 text-center text-xs text-ink-3">
                  Ninguna orden en esta categoría.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ExceptionRow({
  r,
  onShowMold,
}: {
  r: PlannerException;
  onShowMold: (dieId: string) => void;
}) {
  const o = r.order;
  // only a mold that is in the table and lacks a rate is worth looking up
  const showMold =
    r.moldInTable && r.problem !== null && (r.kind === "sinRate" || r.kind === "sinMaquina");
  return (
    <tr className={`${table.tr} align-top`}>
      <td className={`${table.td} font-semibold whitespace-nowrap ${KIND_TEXT[r.kind]}`}>
        {KIND_LABEL[r.kind].row}
      </td>
      <td className={`${table.td} tabular text-ink-3!`}>{o.id}</td>
      <td className={`${table.td} whitespace-nowrap`}>
        <b className={`${table.mono} font-semibold`}>{o.partNumber}</b>
        {o.shopOrder && <span className={`${table.mono} ml-1 text-ink-3`}>SO {o.shopOrder}</span>}
      </td>
      <td className={`${table.td} ${table.mono} whitespace-nowrap`}>
        {o.dieId ?? <span className="font-sans text-warn">sin elegir</span>}
      </td>
      <td className={table.tdNum}>{fmtInt(o.quantity)}</td>
      <td className={`${table.td} ${table.mono} whitespace-nowrap`}>
        {r.machine ?? <span className="font-sans text-ink-3">sin máquina</span>}
      </td>
      <td className={`${table.td} whitespace-nowrap`}>{o.dueDate ? fmtDay(o.dueDate) : "—"}</td>
      <td className={table.td}>
        <span
          className={`inline-flex items-center rounded-badge border px-1.5 leading-[18px] font-semibold ${URGENCY_TONE[o.urgency]}`}
        >
          {URGENCY_LABEL[o.urgency]}
        </span>
      </td>
      <td className={table.td}>
        <Reason r={r} />
      </td>
      <td className={`${table.td} text-right`}>
        {showMold && (
          <button
            type="button"
            onClick={() => onShowMold(o.dieId!)}
            className={`${btnSmall} whitespace-nowrap`}
            title={`Abrir «Moldes y rates» filtrado por el molde ${o.dieId}`}
          >
            Ver en Moldes y rates
          </button>
        )}
      </td>
    </tr>
  );
}

function Reason({ r }: { r: PlannerException }) {
  switch (r.kind) {
    case "tarde":
      return (
        <span className="font-semibold text-hold">
          Termina {r.end !== null ? fmtWhen(r.end) : "—"}, después de la fecha requerida
        </span>
      );
    case "bloqueada":
      return (
        <span className="text-ink">
          {r.problem}
          {r.blockedBy && (
            <span className="block text-ink-3">
              Primera orden sin rate antes: #{r.blockedBy.id} ({r.blockedBy.partNumber}, molde{" "}
              {r.blockedBy.dieId ?? "sin elegir"})
            </span>
          )}
        </span>
      );
    case "sinMaquina":
      return (
        <span className="text-ink">
          Falta asignar máquina
          <span className={`block ${r.problem ? "text-warn" : "text-ink-3"}`}>
            {r.problem ?? (r.rate ? `Rate del molde: ${fmtRate(r.rate)}` : "")}
          </span>
        </span>
      );
    default:
      return <span className="font-semibold text-warn">{r.problem}</span>;
  }
}
