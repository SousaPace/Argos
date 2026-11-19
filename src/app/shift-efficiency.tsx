"use client";

import { useEffect, useState } from "react";
import type { Box } from "@/editor/render";
import {
  formatEfficiency,
  levelColors,
  levelTint,
  type MesaEfficiency,
  type ShiftEfficiency,
} from "@/eficiencia/shift";

/** Eficiencia recomputes on every capture; the map asks every 30 s, apart from its own refresh. */
const POLL_MS = 30_000;
/** After a failed ask. */
const RETRY_MS = 10_000;
/** A good figure is kept through failed asks for this long, then "sin datos". */
const KEEP_MS = 120_000;

export type EfficiencyState =
  | { status: "loading" }
  | { status: "ok"; shift: ShiftEfficiency; detailUrl: string | null }
  | { status: "unavailable"; detailUrl: string | null };

export function useShiftEfficiency(): EfficiencyState {
  const [state, setState] = useState<EfficiencyState>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    // last good answer: a single slow reply (Eficiencia in dev sometimes takes > 10 s) keeps it
    let lastOk: { at: number; state: EfficiencyState } | null = null;
    const load = async () => {
      let next: EfficiencyState;
      try {
        const res = await fetch("/api/eficiencia", { cache: "no-store" });
        const body = (await res.json()) as {
          shift: ShiftEfficiency | null;
          detailUrl: string | null;
        };
        next = body.shift
          ? { status: "ok", shift: body.shift, detailUrl: body.detailUrl }
          : { status: "unavailable", detailUrl: body.detailUrl };
      } catch {
        next = { status: "unavailable", detailUrl: null };
      }
      if (!alive) return;
      if (next.status === "ok") lastOk = { at: Date.now(), state: next };
      const fresh = lastOk && Date.now() - lastOk.at < KEEP_MS;
      setState(next.status === "ok" || !fresh ? next : lastOk!.state);
      // after a failure, try again sooner
      timer = setTimeout(load, next.status === "ok" ? POLL_MS : RETRY_MS);
    };
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return state;
}

/**
 * Over the row of finishing tables: the running shift's overall efficiency in the plant's colors
 * ("—" while nothing is captured, "sin datos" when Eficiencia does not answer). Click = each mesa's
 * figure in the side panel (EfficiencyPanel). `at` = where the badge goes (see badgePlacement: a
 * free spot next to the finishing tables).
 */
export function ShiftEfficiencyBadge({
  at,
  state,
  selected,
  onOpen,
}: {
  at: Box;
  state: EfficiencyState;
  selected: boolean;
  onOpen: () => void;
}) {
  const w = at.x1 - at.x0;
  const h = at.y1 - at.y0;
  const x = at.x0;
  const y = at.y0;
  const shift = state.status === "ok" ? state.shift : null;
  const { bg, ink } = levelColors(shift?.level ?? null);
  const value =
    state.status === "loading" ? "…" : shift ? formatEfficiency(shift.efficiency) : "sin datos";
  const caption = shift
    ? `${shift.running ? "" : "último: "}${shift.shiftLabel} ${shift.shiftRange}`
    : "mesas de acabado";
  const title = shift
    ? `Eficiencia de las mesas de acabado · ${shift.shiftLabel} (${shift.shiftRange})${shift.running ? "" : ", último turno trabajado"} · ${shift.efficiency === null ? "sin horas capturadas todavía" : `real ${shift.real} de meta ${shift.goal}`} · según el tablero de Eficiencia · clic para ver cada mesa`
    : "Eficiencia de las mesas de acabado: el tablero de Eficiencia no respondió";
  return (
    <g
      role="button"
      tabIndex={0}
      className="cursor-pointer"
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen()}
    >
      <title>{title}</title>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={6}
        fill={bg}
        stroke={selected ? "#ffffff" : "#0f1419"}
        strokeWidth={selected ? 6 : 3}
      />
      <text x={x + 12} y={y + 20} fontSize={16} fontWeight={900} fill={ink}>
        EFICIENCIA
      </text>
      <text x={x + 12} y={y + 38} fontSize={13} fontWeight={600} fill={ink}>
        {caption}
      </text>
      <text
        x={x + w - 12}
        y={y + h / 2}
        textAnchor="end"
        dominantBaseline="central"
        fontSize={26}
        fontWeight={900}
        fill={ink}
      >
        {value}
      </text>
    </g>
  );
}

/**
 * Side panel of the finishing tables (2026-11-18, plant request): the shift's totals and one card
 * per mesa, laid out like Eficiencia's board (name bar with the running part, big efficiency on its
 * level's tint, real of accumulated goal). Only what the contract publishes: rate and hour by hour
 * stay in Eficiencia's board.
 */
export function EfficiencyPanel({
  state,
  onClose,
}: {
  state: EfficiencyState;
  onClose: () => void;
}) {
  const shift = state.status === "ok" ? state.shift : null;
  const detailUrl = state.status === "loading" ? null : state.detailUrl;
  return (
    <aside className="flex min-h-0 flex-col gap-2 overflow-hidden rounded border-2 border-ink bg-panel p-3">
      <header className="flex items-start gap-2">
        <div className="min-w-0">
          <h2 className="text-xl font-black">Eficiencia · mesas de acabado</h2>
          <p className="text-xs text-ink-3">
            {shift
              ? `${shift.shiftLabel} · ${shift.shiftRange} · ${shift.running ? "en curso" : "último turno trabajado"}`
              : state.status === "loading"
                ? "Cargando…"
                : "El tablero de Eficiencia no respondió"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded border-2 border-ink px-3 py-1 font-bold"
        >
          Cerrar
        </button>
      </header>
      {shift && (
        <>
          <div className="grid shrink-0 grid-cols-3 gap-2">
            <Total label="Meta acumulada" value={Math.round(shift.goal).toLocaleString("es-MX")} />
            <Total label="Real" value={shift.real.toLocaleString("es-MX")} />
            <Total
              label="Eficiencia"
              value={formatEfficiency(shift.efficiency)}
              ink={levelTint(shift.level).ink}
            />
          </div>
          {shift.mesas.length === 0 ? (
            <p className="text-sm text-ink-3">Eficiencia no publicó mesas para este turno.</p>
          ) : (
            <ul
              className="grid min-h-0 flex-1 auto-rows-fr grid-cols-2 gap-2"
              aria-label="Eficiencia por mesa"
            >
              {shift.mesas.map((m) => (
                <MesaCard key={m.id || m.name} mesa={m} />
              ))}
            </ul>
          )}
        </>
      )}
      <p className="shrink-0 text-xs text-ink-3">
        Datos del tablero de Eficiencia (se actualiza cada 30 s). El ritmo y la captura hora por
        hora están en su tablero
        {detailUrl ? (
          <>
            :{" "}
            <a href={detailUrl} target="_blank" rel="noopener" className="font-bold underline">
              abrir tablero
            </a>
          </>
        ) : (
          "."
        )}
      </p>
    </aside>
  );
}

function Total({ label, value, ink }: { label: string; value: string; ink?: string }) {
  return (
    <div className="rounded bg-canvas px-2 py-1">
      <p className="text-xs font-bold tracking-wide text-ink-3 uppercase">{label}</p>
      <p className="text-2xl font-black tabular-nums" style={ink ? { color: ink } : undefined}>
        {value}
      </p>
    </div>
  );
}

function MesaCard({ mesa: m }: { mesa: MesaEfficiency }) {
  const tint = levelTint(m.level);
  return (
    <li className="flex min-h-0 flex-col overflow-hidden rounded border-2 border-ink">
      <p className="flex items-baseline gap-2 bg-[#14304f] px-2 py-0.5 text-white">
        <span className="shrink-0 text-sm font-black">{m.name}</span>
        <span
          className={`ml-auto truncate text-sm tabular-nums ${m.runningPart ? "font-black" : "text-xs opacity-70"}`}
          title={m.runningPart ? `Corriendo: ${m.runningPart}` : "Sin parte corriendo en su plan"}
        >
          {m.runningPart ?? "sin parte en curso"}
        </span>
      </p>
      <div
        className="flex flex-1 flex-col items-center justify-center px-1"
        style={{ background: tint.bg }}
      >
        <p className="text-3xl leading-tight font-black tabular-nums" style={{ color: tint.ink }}>
          {formatEfficiency(m.efficiency)}
        </p>
        <p className="text-xs tabular-nums">
          {m.efficiency === null
            ? "sin horas capturadas"
            : `${m.real.toLocaleString("es-MX")} de ${Math.round(m.goal).toLocaleString("es-MX")} meta acumulada`}
        </p>
      </div>
    </li>
  );
}
