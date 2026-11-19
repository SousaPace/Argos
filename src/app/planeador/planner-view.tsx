"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState, type DragEvent } from "react";
import { DAY_MS, addDays, dayStart, isWorkingDay, weekDays } from "@/planner/calendar";
import {
  fmtDay,
  fmtHours,
  fmtInt,
  fmtLongDay,
  fmtRate,
  fmtWhen,
  workingSegments,
} from "@/planner/format";
import {
  URGENCY_LABEL,
  comparePressure,
  machinePressure,
  planAll,
  rateTables,
  recommend,
  type Arrangement,
  type MachineRate,
  type MoldRate,
  type Planned,
  type PlannerOrder,
} from "@/planner/schedule";
import { ImportPanel } from "./import-panel";
import type { Run } from "@/planner/runs";
import { MoldsTable } from "./molds-table";
import type { PlannerSnapshot } from "@/planner/store";
import { OrderForm, UrgencyDot, type Part } from "./order-form";

const BLOCK: Record<PlannerOrder["urgency"], string> = {
  alta: "border-hold bg-hold text-white",
  media: "border-warn bg-warn-bg text-warn",
  baja: "border-wait bg-wait-bg text-wait",
};

const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, "");

export function PlannerView({
  machines,
  molds,
  machineRates,
  orders,
  parts,
  today,
  monday,
  nowTime,
  runs,
  previous,
}: {
  machines: string[];
  molds: MoldRate[];
  machineRates: MachineRate[];
  orders: PlannerOrder[];
  parts: Part[];
  today: string;
  monday: string;
  /** Plant time now, rounded up to the next hour ("10:00"): the recommended plan starts there. */
  nowTime: string;
  /** What each machine ran in the week shown (completed / running). */
  runs: Run[];
  /** The schedule saved before the last recommended plan (null = nothing to go back to). */
  previous: PlannerSnapshot | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"programa" | "moldes">("programa");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"numero" | "urgencia">("numero");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<PlannerOrder | null>(null);
  const [undo, setUndo] = useState<{ label: string; moves: Arrangement[] } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  // saved schedule already put back (hides its button before the page reloads)
  const [restored, setRestored] = useState<number | null>(null);
  // the order being typed in "Nueva orden", drawn as a projection before it is added
  const [preview, setPreview] = useState<Planned[]>([]);

  const tables = useMemo(() => rateTables(molds, machineRates), [molds, machineRates]);
  const plans = useMemo(() => planAll(orders, tables, today), [orders, tables, today]);
  const days = weekDays(monday);
  const weekStart = dayStart(monday);
  const weekEnd = weekStart + 7 * DAY_MS;

  const q = norm(search.trim());
  const matches = (o: PlannerOrder) =>
    !q || norm(o.partNumber).includes(q) || norm(o.dieId ?? "").includes(q);
  const unassigned = orders.filter((o) => !o.machine && matches(o));
  const rows = machines
    .map((m) => ({ machine: m, planned: plans.get(m) ?? [] }))
    .filter(
      (r) => !q || r.planned.some((p) => matches(p.order)) || runsOf(r.machine).some(runMatches),
    );
  if (sortBy === "urgencia")
    rows.sort((a, b) =>
      a.planned.length && b.planned.length
        ? comparePressure(machinePressure(a.planned), machinePressure(b.planned))
        : b.planned.length - a.planned.length,
    );
  const runMatches = (r: Run) =>
    !q || norm(r.part ?? "").includes(q) || norm(r.dieId ?? "").includes(q);
  const runsOf = (m: string) => runs.filter((r) => r.machine === m);
  const ranShots = runs.reduce((s, r) => s + r.shots, 0);
  const ranPieces = runs.reduce((s, r) => s + (r.pieces ?? 0), 0);
  const ranNoCav = runs.filter((r) => r.pieces === null).length;
  const late = [...plans.values()].flat().filter((p) => p.late).length;
  const noDates = [...plans.values()].flat().filter((p) => p.problem).length;

  const toggle = (m: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(m)) n.delete(m);
      else n.add(m);
      return n;
    });

  /**
   * Saves moves; `before` is what an undo puts back. `snapshot`: also keep `before` in the database
   * (the recommended plan), for "Regresar a la programación anterior" even after a reload.
   */
  const move = async (
    moves: Arrangement[],
    before: Arrangement[],
    label: string,
    snapshot?: string,
  ) => {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/planner/arrange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          snapshot ? { moves, snapshot: { label: snapshot, moves: before } } : { moves },
        ),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setMessage(`No se pudo: ${body.error ?? res.status}`);
      setUndo(before.length ? { label, moves: before } : null);
      setMessage(`✓ ${label}`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };
  const where = (o: PlannerOrder): Arrangement => ({
    id: o.id,
    machine: o.machine,
    startOn: o.startOn,
    startTime: o.startTime,
    seq: o.seq,
  });

  /** An order dropped on a machine's day: runs there, not before that day, after that day's others. */
  const dropOn = (machine: string | null, day: string | null) => (e: DragEvent) => {
    e.preventDefault();
    const id = Number(e.dataTransfer.getData("text/plain"));
    const o = orders.find((x) => x.id === id);
    if (!o) return;
    const seq = machine
      ? Math.max(
          -1,
          ...orders
            .filter((x) => x.id !== id && x.machine === machine && x.startOn === day)
            .map((x) => x.seq),
        ) + 1
      : 0;
    if (o.machine === machine && o.startOn === day) return;
    void move(
      [{ id, machine, startOn: day, startTime: machine ? o.startTime : null, seq }],
      [where(o)],
      machine
        ? `Orden #${id} a ${machine}, desde el ${fmtDay(day!)}.`
        : `Orden #${id} quitada de ${o.machine} (sin máquina).`,
    );
    if (machine) setOpen((s) => new Set(s).add(machine));
  };
  const allowDrop = (e: DragEvent) => e.preventDefault();
  const drag = (o: PlannerOrder) => (e: DragEvent) => {
    e.dataTransfer.setData("text/plain", String(o.id));
    e.dataTransfer.effectAllowed = "move";
  };

  /** Moves an order one place up or down in its machine; it takes that place's start day. */
  const shift = (machine: string, index: number, by: -1 | 1) => {
    const queue = (plans.get(machine) ?? []).map((p) => p.order);
    const j = index + by;
    if (j < 0 || j >= queue.length) return;
    const next = [...queue];
    [next[index], next[j]] = [next[j], next[index]];
    void move(
      next.map((o, k) => ({
        id: o.id,
        machine,
        startOn: queue[k].startOn,
        startTime: queue[k].startTime,
        seq: k,
      })),
      queue.map(where),
      `Orden #${queue[index].id} movida ${by < 0 ? "antes" : "después"} en ${machine}.`,
    );
  };

  const recommended = () => {
    const moves = recommend(orders, tables, today, nowTime);
    if (!moves.length) return setMessage("No hay órdenes con máquina para reordenar.");
    const machinesTouched = new Set(moves.map((m) => m.machine)).size;
    if (
      !confirm(
        `Programación recomendada: reordena ${moves.length} órdenes en ${machinesTouched} máquinas.\n` +
          "En cada máquina: primero urgencia Alta, luego Media y Baja; con la misma urgencia, la fecha requerida más cercana. " +
          `Todas corren seguidas desde hoy a las ${nowTime}. Las órdenes sin máquina no se mueven.\n\n¿Continuar? (se puede deshacer)`,
      )
    )
      return;
    const before = orders.filter((o) => o.machine).map(where);
    setSortBy("urgencia");
    void move(
      moves,
      before,
      "Programación recomendada aplicada (máquinas más urgentes arriba).",
      "Antes de la programación recomendada",
    );
  };

  /** Puts the schedule back as it was before the last recommended plan (saved in the database). */
  const goBack = async () => {
    if (!previous) return;
    const at = previous.takenAtLabel ?? previous.takenAt;
    if (
      !confirm(
        `Regresar a la programación anterior (la que había el ${at}, antes de la recomendada).\n` +
          `Vuelven a su máquina, día y orden ${previous.orders} órdenes; lo que hayas movido después en esas órdenes se pierde. ` +
          "Las órdenes agregadas después no se mueven.\n\n¿Continuar?",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/planner/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: previous.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setMessage(`No se pudo: ${body.error ?? res.status}`);
      setUndo(null);
      setRestored(previous.id);
      setMessage(`✓ Programación anterior restaurada (${body.moved} órdenes).`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (o: PlannerOrder) => {
    const reason = prompt(
      `¿Por qué se quita la orden #${o.id} (${o.partNumber}, ${fmtInt(o.quantity)} pz)? Ej.: terminada, cancelada`,
    );
    if (!reason?.trim()) return;
    const res = await fetch(
      `/api/planner/orders?id=${o.id}&reason=${encodeURIComponent(reason.trim())}`,
      { method: "DELETE" },
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return alert(body.error ?? `Error ${res.status}`);
    router.refresh();
  };

  const tabBtn = (t: typeof tab, label: string) => (
    <button
      type="button"
      onClick={() => setTab(t)}
      className={`border-b-4 px-3 py-1 font-black ${tab === t ? "border-ink" : "border-transparent text-ink-3"}`}
    >
      {label}
    </button>
  );

  return (
    <main className="flex flex-col gap-2 p-2 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <h1 className="mr-2 text-lg font-black">Planeador de máquinas</h1>
        {tabBtn("programa", "Programa")}
        {tabBtn("moldes", "Moldes y rates")}
        <button
          type="button"
          onClick={() => {
            setTab("programa");
            setImporting((v) => !v);
          }}
          className="ml-4 rounded border-2 border-ink px-2 py-0.5 text-xs font-bold"
        >
          Importar Excel
        </button>
        <a
          href={`/api/planner/export?semana=${monday}`}
          className="rounded border-2 border-ink px-2 py-0.5 text-xs font-bold"
        >
          Exportar a Excel
        </a>
        <span className="ml-auto text-xs text-ink-3">
          24 h de lunes a sábado al 100 % del rate estándar · domingo no produce · pz/h = tiros/h ×
          cavidades
        </span>
      </div>

      {importing && tab === "programa" && <ImportPanel onClose={() => setImporting(false)} />}
      {tab === "moldes" ? (
        <MoldsTable molds={molds} machineRates={machineRates} machines={machines} parts={parts} />
      ) : (
        <div className="grid grid-cols-[22rem_1fr] items-start gap-2">
          <div className="flex flex-col gap-2">
            <OrderForm
              machines={machines}
              molds={molds}
              tables={tables}
              plans={plans}
              parts={parts}
              today={today}
              editing={editing}
              onStopEdit={() => setEditing(null)}
              onPreview={setPreview}
            />
            <section
              onDragOver={allowDrop}
              onDrop={dropOn(null, null)}
              className="flex flex-col gap-1 rounded border-2 border-dashed border-ink bg-panel p-2"
            >
              <h2 className="font-black">
                Sin máquina ({unassigned.length})
                <span className="ml-1 text-xs font-normal text-ink-3">
                  arrastra a una máquina y día · suelta aquí para quitarla de su máquina
                </span>
              </h2>
              {unassigned.map((o) => (
                <div
                  key={o.id}
                  draggable
                  onDragStart={drag(o)}
                  className="flex cursor-grab items-center gap-2 rounded border border-line bg-canvas px-2 py-1 text-xs"
                >
                  <UrgencyDot urgency={o.urgency} />
                  <span className="flex-1">
                    <b>{o.partNumber}</b> · {fmtInt(o.quantity)} pz · molde{" "}
                    {o.dieId ?? <span className="text-warn">sin elegir</span>}
                    {o.dueDate && <> · para el {fmtDay(o.dueDate)}</>}
                  </span>
                  <OrderActions o={o} onEdit={() => setEditing(o)} onRemove={() => remove(o)} />
                </div>
              ))}
              {unassigned.length === 0 && (
                <p className="text-xs text-ink-3">
                  {q ? "Ninguna coincide con la búsqueda." : "Todas las órdenes tienen máquina."}
                </p>
              )}
            </section>
          </div>

          <section className="flex flex-col gap-1 rounded border-2 border-ink bg-panel p-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/planeador?semana=${addDays(monday, -7)}`}
                className="rounded border border-ink px-2 font-bold"
              >
                ‹ Semana anterior
              </Link>
              <b className="text-base">Semana del {fmtLongDay(monday)}</b>
              <Link
                href={`/planeador?semana=${addDays(monday, 7)}`}
                className="rounded border border-ink px-2 font-bold"
              >
                Semana siguiente ›
              </Link>
              <Link href="/planeador" className="text-xs underline">
                Esta semana
              </Link>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar N° de pieza o N° de molde"
                className="ml-auto w-60 rounded border border-line px-1 py-0.5"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded border border-line px-1 py-0.5 text-xs"
                aria-label="Ordenar máquinas"
              >
                <option value="numero">Máquinas por número</option>
                <option value="urgencia">Máquinas más urgentes arriba</option>
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={recommended}
                className="rounded border-2 border-ink bg-ink px-2 py-0.5 font-black text-white disabled:opacity-50"
              >
                Programación recomendada
              </button>
              {previous && previous.id !== restored && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void goBack()}
                  title={`La programación que había el ${previous.takenAtLabel ?? previous.takenAt}, antes de aplicar la recomendada (${previous.orders} órdenes).`}
                  className="rounded border-2 border-ink bg-white px-2 py-0.5 font-black disabled:opacity-50"
                >
                  ↶ Regresar a la programación anterior
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {(["alta", "media", "baja"] as const).map((u) => (
                <span key={u} className="flex items-center gap-1">
                  <UrgencyDot urgency={u} /> {URGENCY_LABEL[u]}
                </span>
              ))}
              <span className="font-bold text-hold">⚠ = termina después de la fecha requerida</span>
              {preview.length > 0 && (
                <span className="rounded border-2 border-dashed border-ink px-1 font-bold">
                  Proyección de la nueva orden (aún no agregada):{" "}
                  {previewSummary(preview, weekStart, weekEnd)}
                </span>
              )}
              {late > 0 && <b className="text-hold">{late} órdenes tarde</b>}
              {noDates > 0 && <b className="text-warn">{noDates} órdenes sin fecha (falta rate)</b>}
              {message && <span className="font-bold text-ok">{message}</span>}
              {undo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void move(undo.moves, [], "Deshecho.")}
                  className="rounded border border-ink px-2 font-bold"
                >
                  Deshacer
                </button>
              )}
              {runs.length > 0 && (
                <span className="font-bold text-ok">
                  ✓ Corrido esta semana: {fmtInt(ranShots)} disparos
                  {ranPieces > 0 && ` · ${fmtInt(ranPieces)} piezas`}
                  {ranNoCav > 0 && ` (${ranNoCav} corridas sin cavidades: solo disparos)`}
                </span>
              )}
              {q && (
                <span className="text-ink-3">
                  Búsqueda: {rows.length} máquinas con órdenes que coinciden
                </span>
              )}
            </div>

            <div className="grid grid-cols-[8rem_1fr] text-xs">
              <div />
              <div className="grid grid-cols-7">
                {days.map((d) => (
                  <div
                    key={d}
                    className={`border-l border-line px-1 py-0.5 text-center font-bold ${
                      d === today ? "bg-wait-bg text-wait" : ""
                    } ${isWorkingDay(d) ? "" : "text-ink-3"}`}
                  >
                    {fmtDay(d)}
                    {!isWorkingDay(d) && " · no produce"}
                  </div>
                ))}
              </div>
              {rows.map(({ machine, planned }) => (
                <Fragment key={machine}>
                  <button
                    type="button"
                    onClick={() => toggle(machine)}
                    className={`flex items-center gap-1 border-t border-line px-1 text-left ${
                      planned.length || runsOf(machine).length ? "font-black" : "text-ink-3"
                    }`}
                    title={planned.length ? "Ver su programación" : "Sin programación"}
                  >
                    <span>{open.has(machine) ? "▾" : "▸"}</span>
                    {machine}
                    {planned.length > 0 && (
                      <span className="rounded bg-ink px-1 text-[10px] text-white">
                        {planned.length}
                      </span>
                    )}
                    {planned.some((p) => p.late) && <span className="text-hold">⚠</span>}
                    {planned.some((p) => p.problem) && (
                      <span className="text-warn" title="Órdenes sin rate">
                        ?
                      </span>
                    )}
                  </button>
                  <div className="relative h-11 border-t border-line">
                    <div className="absolute inset-0 grid grid-cols-7">
                      {days.map((d) => (
                        <div
                          key={d}
                          onDragOver={allowDrop}
                          onDrop={dropOn(machine, d)}
                          className={`border-l border-line ${
                            !isWorkingDay(d)
                              ? "bg-[repeating-linear-gradient(45deg,#eef1f4_0_4px,#fff_4px_8px)]"
                              : d === today
                                ? "bg-wait-bg/40"
                                : ""
                          }`}
                        />
                      ))}
                    </div>
                    {planned.map((p) => (
                      <Blocks
                        key={p.order.id}
                        p={p}
                        weekStart={weekStart}
                        weekEnd={weekEnd}
                        dim={!matches(p.order)}
                        onDragStart={drag(p.order)}
                        onClick={() => setOpen((s) => new Set(s).add(machine))}
                      />
                    ))}
                    {preview
                      .filter((p) => p.order.machine === machine)
                      .map((p) => (
                        <PreviewBlocks
                          key="preview"
                          p={p}
                          weekStart={weekStart}
                          weekEnd={weekEnd}
                        />
                      ))}
                    {runsOf(machine).map((r) => (
                      <RunBlock
                        key={r.start}
                        r={r}
                        weekStart={weekStart}
                        weekEnd={weekEnd}
                        dim={!runMatches(r)}
                        onClick={() => setOpen((s) => new Set(s).add(machine))}
                      />
                    ))}
                  </div>
                  {open.has(machine) && (
                    <div className="col-span-2 mb-1 border-t border-line bg-canvas p-1">
                      <MachineQueue
                        machine={machine}
                        planned={planned}
                        matches={matches}
                        onShift={(i, by) => shift(machine, i, by)}
                        onEdit={setEditing}
                        onRemove={remove}
                        busy={busy}
                      />
                      <RunsTable runs={runsOf(machine)} />
                    </div>
                  )}
                </Fragment>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

/** An order drawn on its machine's row: one piece per working stretch inside the week. */
function Blocks({
  p,
  weekStart,
  weekEnd,
  dim,
  onDragStart,
  onClick,
}: {
  p: Planned;
  weekStart: number;
  weekEnd: number;
  dim: boolean;
  onDragStart: (e: DragEvent) => void;
  onClick: () => void;
}) {
  if (p.start === null || p.end === null) return null;
  const span = weekEnd - weekStart;
  const o = p.order;
  const title =
    `#${o.id} ${o.partNumber} · ${fmtInt(o.quantity)} pz · molde ${o.dieId}\n` +
    `${fmtWhen(p.start)} → ${fmtWhen(p.end)} (${fmtHours(p.hours!)})\n` +
    `Urgencia ${URGENCY_LABEL[o.urgency]}${o.dueDate ? ` · se necesita el ${fmtDay(o.dueDate)}` : ""}` +
    (p.late ? "\n⚠ TERMINA TARDE" : "");
  return (
    <>
      {workingSegments(p.start, p.end)
        .filter(([a, b]) => b > weekStart && a < weekEnd)
        .map(([a, b]) => {
          const from = Math.max(a, weekStart);
          const to = Math.min(b, weekEnd);
          return (
            <div
              key={a}
              draggable
              onDragStart={onDragStart}
              onClick={onClick}
              title={title}
              style={{
                left: `${((from - weekStart) / span) * 100}%`,
                width: `${((to - from) / span) * 100}%`,
              }}
              className={`absolute top-0.5 h-6 cursor-grab overflow-hidden rounded border px-1 text-[11px] leading-[1.35rem] font-bold whitespace-nowrap ${BLOCK[o.urgency]} ${
                p.late ? "ring-2 ring-hold ring-offset-1" : ""
              } ${dim ? "opacity-25" : ""}`}
            >
              {p.late && "⚠ "}
              {o.partNumber} · {fmtInt(o.quantity)}
            </div>
          );
        })}
    </>
  );
}

/**
 * The order being typed, where it would run if added now: dashed and see-through, not draggable,
 * so it reads as "not there yet". Gone when the order is added or the form is cleared.
 */
function PreviewBlocks({
  p,
  weekStart,
  weekEnd,
}: {
  p: Planned;
  weekStart: number;
  weekEnd: number;
}) {
  if (p.start === null || p.end === null) return null;
  const span = weekEnd - weekStart;
  const o = p.order;
  const title =
    `PROYECCIÓN (aún no agregada) · ${o.partNumber} · ${fmtInt(o.quantity)} pz\n` +
    `${fmtWhen(p.start)} → ${fmtWhen(p.end)} (${fmtHours(p.hours!)})` +
    (p.late ? "\n⚠ TERMINARÍA TARDE" : "");
  return (
    <>
      {workingSegments(p.start, p.end)
        .filter(([a, b]) => b > weekStart && a < weekEnd)
        .map(([a, b]) => {
          const from = Math.max(a, weekStart);
          const to = Math.min(b, weekEnd);
          return (
            <div
              key={a}
              title={title}
              style={{
                left: `${((from - weekStart) / span) * 100}%`,
                width: `${((to - from) / span) * 100}%`,
              }}
              className={`absolute top-0.5 h-6 overflow-hidden rounded border-2 border-dashed border-ink bg-white/60 px-1 text-[11px] leading-[1.2rem] font-bold whitespace-nowrap text-ink ${
                p.late ? "ring-2 ring-hold ring-offset-1" : ""
              }`}
            >
              {p.late && "⚠ "}
              Proyección · {o.partNumber} · {fmtInt(o.quantity)}
            </div>
          );
        })}
    </>
  );
}

/** "DCM 3 vie 13 nov 00:00 → 12:11 …", and a note when part of it falls outside the week shown. */
function previewSummary(preview: Planned[], weekStart: number, weekEnd: number): string {
  const outside = preview.some((p) => p.start! >= weekEnd || p.end! <= weekStart);
  return (
    preview.map((p) => `${p.order.machine} → termina ${fmtWhen(p.end!)}`).join(" · ") +
    (outside ? " · parte cae fuera de esta semana" : "")
  );
}

/** A machine's orders in the order it runs them, with their dates. */
function MachineQueue({
  machine,
  planned,
  matches,
  onShift,
  onEdit,
  onRemove,
  busy,
}: {
  machine: string;
  planned: Planned[];
  matches: (o: PlannerOrder) => boolean;
  onShift: (index: number, by: -1 | 1) => void;
  onEdit: (o: PlannerOrder) => void;
  onRemove: (o: PlannerOrder) => void;
  busy: boolean;
}) {
  if (!planned.length)
    return (
      <p className="px-1 text-ink-3">
        {machine} no tiene programación. Arrastra una orden a uno de sus días.
      </p>
    );
  return (
    <table className="w-full [&_td]:pr-2 [&_th]:pr-2">
      <thead className="text-left text-ink-3">
        <tr>
          <th />
          <th>#</th>
          <th>Pieza</th>
          <th>Molde</th>
          <th className="text-right">Piezas</th>
          <th>Rate</th>
          <th className="text-right">Tiempo</th>
          <th>Inicia</th>
          <th>Termina</th>
          <th>Se necesita</th>
          <th>Urgencia</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {planned.map((p, i) => (
          <tr
            key={p.order.id}
            className={`border-t border-line ${p.late ? "bg-hold-bg" : ""} ${matches(p.order) ? "" : "opacity-40"}`}
          >
            <td className="whitespace-nowrap">
              <button
                type="button"
                disabled={busy || i === 0}
                onClick={() => onShift(i, -1)}
                className="px-1 font-bold disabled:opacity-30"
                title="Antes"
              >
                ↑
              </button>
              <button
                type="button"
                disabled={busy || i === planned.length - 1}
                onClick={() => onShift(i, 1)}
                className="px-1 font-bold disabled:opacity-30"
                title="Después"
              >
                ↓
              </button>
            </td>
            <td className="tabular-nums text-ink-3">{p.order.id}</td>
            <td>
              <b>{p.order.partNumber}</b>
              {p.order.shopOrder && <span className="ml-1 text-ink-3">SO {p.order.shopOrder}</span>}
              {p.order.splitGroup && (
                <span
                  className="ml-1 rounded bg-wait-bg px-1 text-wait"
                  title="Orden repartida entre máquinas"
                >
                  reparto #{p.order.splitGroup}
                </span>
              )}
            </td>
            <td>{p.order.dieId ?? "—"}</td>
            <td className="text-right tabular-nums">{fmtInt(p.order.quantity)}</td>
            <td>
              {p.rate ? fmtRate(p.rate) : <span className="font-bold text-warn">{p.problem}</span>}
            </td>
            <td className="text-right tabular-nums">
              {p.hours === null ? "—" : fmtHours(p.hours)}
            </td>
            <td>{p.start === null ? "—" : fmtWhen(p.start)}</td>
            <td className={p.late ? "font-bold text-hold" : "font-bold"}>
              {p.end === null ? (
                p.rate ? (
                  <span className="text-warn">{p.problem}</span>
                ) : (
                  "—"
                )
              ) : (
                fmtWhen(p.end)
              )}
            </td>
            <td>
              {p.order.dueDate ? fmtDay(p.order.dueDate) : "—"}
              {p.late && <b className="ml-1 text-hold">⚠ TARDE</b>}
            </td>
            <td>
              <span className="flex items-center gap-1">
                <UrgencyDot urgency={p.order.urgency} /> {URGENCY_LABEL[p.order.urgency]}
              </span>
            </td>
            <td>
              <OrderActions
                o={p.order}
                onEdit={() => onEdit(p.order)}
                onRemove={() => onRemove(p.order)}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function OrderActions({
  o,
  onEdit,
  onRemove,
}: {
  o: PlannerOrder;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <span className="flex justify-end gap-1" title={o.note ?? undefined}>
      <button type="button" onClick={onEdit} className="rounded border border-ink px-1">
        Editar
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="rounded border border-hold px-1 text-hold"
      >
        Quitar
      </button>
    </span>
  );
}

/** What a machine actually ran: a green band under its plan. */
function RunBlock({
  r,
  weekStart,
  weekEnd,
  dim,
  onClick,
}: {
  r: Run;
  weekStart: number;
  weekEnd: number;
  dim: boolean;
  onClick: () => void;
}) {
  const from = Math.max(r.start, weekStart);
  const to = Math.min(r.end, weekEnd);
  if (to <= from) return null;
  const span = weekEnd - weekStart;
  const what = r.part ?? r.dieId ?? "molde sin registro";
  return (
    <div
      onClick={onClick}
      title={
        `${r.status === "completado" ? "✓ Completado" : "▶ En curso"} · ${what}${r.dieId && r.part ? ` (molde ${r.dieId})` : ""}\n` +
        `${fmtWhen(r.start)} → ${fmtWhen(r.end)}\n` +
        `${fmtInt(r.shots)} disparos` +
        (r.pieces !== null
          ? ` × ${r.cavities} cav = ${fmtInt(r.pieces)} piezas`
          : " · sin cavidades: no se calculan piezas")
      }
      style={{
        left: `${((from - weekStart) / span) * 100}%`,
        width: `${((to - from) / span) * 100}%`,
      }}
      className={`absolute bottom-0.5 h-3.5 cursor-pointer overflow-hidden rounded-sm border px-0.5 text-[9px] leading-[0.8rem] font-bold whitespace-nowrap ${
        r.status === "completado"
          ? "border-ok bg-ok-bg text-ok"
          : "border-dashed border-ok bg-white text-ok"
      } ${r.dieId ? "" : "opacity-70"} ${dim ? "opacity-25" : ""}`}
    >
      {r.status === "completado" ? "✓" : "▶"} {what} ·{" "}
      {r.pieces !== null ? `${fmtInt(r.pieces)} pz` : `${fmtInt(r.shots)} disp`}
    </div>
  );
}

/** The runs of a machine in the week shown, with their status. */
function RunsTable({ runs }: { runs: Run[] }) {
  if (!runs.length) return null;
  return (
    <>
      <p className="mt-2 px-1 font-black text-ok">Lo que corrió esta semana (Symphony)</p>
      <table className="w-full [&_td]:pr-2 [&_th]:pr-2">
        <thead className="text-left text-ink-3">
          <tr>
            <th>Estado</th>
            <th>Pieza</th>
            <th>Molde</th>
            <th>Desde</th>
            <th>Hasta</th>
            <th className="text-right">Disparos</th>
            <th className="text-right">Cav</th>
            <th className="text-right">Piezas</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.start} className="border-t border-line">
              <td className="font-bold text-ok">
                {r.status === "completado" ? "✓ Completado" : "▶ En curso"}
              </td>
              <td className="font-bold">{r.part ?? "—"}</td>
              <td>{r.dieId ?? <span className="text-ink-3">sin registro del molde</span>}</td>
              <td>{fmtWhen(r.start)}</td>
              <td>{fmtWhen(r.end)}</td>
              <td className="text-right tabular-nums">{fmtInt(r.shots)}</td>
              <td className="text-right">{r.cavities ?? "—"}</td>
              <td className="text-right font-bold tabular-nums">
                {r.pieces !== null ? (
                  fmtInt(r.pieces)
                ) : (
                  <span className="text-warn">sin cavidades</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
