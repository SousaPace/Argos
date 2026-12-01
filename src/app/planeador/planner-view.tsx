"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type DragEvent } from "react";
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
  URGENCIES,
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
import { classifyExceptions } from "@/planner/exceptions";
import { fmtClock, plantWallClock, weekFraction } from "@/planner/now";
import { ExceptionDetail, ExceptionIndicator } from "./exceptions-panel";
import { ImportPanel } from "./import-panel";
import type { Run } from "@/planner/runs";
import { MoldsTable } from "./molds-table";
import type { PlannerSnapshot } from "@/planner/store";
import { OrderForm, UrgencyDot, type Part } from "./order-form";
import { btnSmall, btnSmallDanger, URGENCY_EDGE, URGENCY_TONE } from "./styles";
import { Badge, btnPrimary, btnSecondary, inputClass, segItem, segmented, table } from "@/ui/kit";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ListOrdered,
  Search,
  TriangleAlert,
  Undo2,
  Upload,
} from "lucide-react";

const BLOCK = URGENCY_TONE;

/** Days the plant does not produce: soft gray with a discreet diagonal hatch. */
const OFF_DAY =
  "bg-canvas bg-[repeating-linear-gradient(135deg,var(--color-line)_0_1px,transparent_1px_7px)]";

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
  timeZone,
  now,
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
  /** The plant's time zone (PLANT_TIME_ZONE), for the "now" line. */
  timeZone: string;
  /** Server time of the render (epoch ms): the "now" line starts there, so it hydrates the same. */
  now: number;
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
  const [showExceptions, setShowExceptions] = useState(false);
  // a mold opened from the exceptions: "Moldes y rates" starts filtered by it
  const [moldQuery, setMoldQuery] = useState("");
  // the "now" line moves once a minute (one interval for the whole view, no animation)
  const [clock, setClock] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const tables = useMemo(() => rateTables(molds, machineRates), [molds, machineRates]);
  const plans = useMemo(() => planAll(orders, tables, today), [orders, tables, today]);
  const days = weekDays(monday);
  const weekStart = dayStart(monday);
  const weekEnd = weekStart + 7 * DAY_MS;
  const wallNow = plantWallClock(new Date(clock), timeZone);
  const nowAt = weekFraction(wallNow, weekStart);
  const exceptions = useMemo(
    () => classifyExceptions(plans, orders, tables),
    [plans, orders, tables],
  );

  const q = norm(search.trim());
  const matches = (o: PlannerOrder) =>
    !q || norm(o.partNumber).includes(q) || norm(o.dieId ?? "").includes(q);
  const unassigned = orders.filter((o) => !o.machine && matches(o));
  // declared before `rows`: its filter calls them right away (a search would hit them uninitialized)
  const runMatches = (r: Run) =>
    !q || norm(r.part ?? "").includes(q) || norm(r.dieId ?? "").includes(q);
  const runsOf = (m: string) => runs.filter((r) => r.machine === m);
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
  const ranShots = runs.reduce((s, r) => s + r.shots, 0);
  const ranPieces = runs.reduce((s, r) => s + (r.pieces ?? 0), 0);
  const ranNoCav = runs.filter((r) => r.pieces === null).length;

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
      role="tab"
      aria-selected={tab === t}
      onClick={() => {
        // switching tabs by hand drops the mold opened from the exceptions; re-clicking the
        // current tab keeps it (and whatever was typed or being edited in the molds table)
        if (t === tab) return;
        setMoldQuery("");
        setTab(t);
      }}
      className={segItem(tab === t)}
    >
      {label}
    </button>
  );

  return (
    <main className="flex min-w-0 flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col">
          <h1 className="text-lg font-semibold text-ink">Planeador de máquinas</h1>
          <p className="text-xs text-ink-3">
            24 h de lunes a sábado al 100 % del rate estándar · domingo no produce · pz/h = tiros/h
            × cavidades
          </p>
        </div>
        <div role="tablist" aria-label="Vista del planeador" className={segmented}>
          {tabBtn("programa", "Programa")}
          {tabBtn("moldes", "Moldes y rates")}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={importing && tab === "programa"}
            onClick={() => {
              setTab("programa");
              setImporting((v) => !v);
            }}
            className={btnSecondary}
          >
            <Upload size={16} aria-hidden />
            Importar Excel
          </button>
          <a href={`/api/planner/export?semana=${monday}`} className={btnSecondary}>
            <Download size={16} aria-hidden />
            Exportar a Excel
          </a>
        </div>
      </div>

      {importing && tab === "programa" && <ImportPanel onClose={() => setImporting(false)} />}
      {tab === "moldes" ? (
        <MoldsTable
          key={moldQuery}
          initialQuery={moldQuery}
          molds={molds}
          machineRates={machineRates}
          machines={machines}
          parts={parts}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-3">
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
              className="flex flex-col gap-1.5 rounded-card border border-dashed border-silver bg-surface-2/60 p-2.5"
            >
              <h2 className="text-sm font-semibold text-ink">
                Sin máquina <span className="tabular text-ink-3">({unassigned.length})</span>
                <span className="block text-xs font-normal text-ink-3">
                  arrastra a una máquina y día · suelta aquí para quitarla de su máquina
                </span>
              </h2>
              {unassigned.map((o) => (
                <div
                  key={o.id}
                  draggable
                  onDragStart={drag(o)}
                  className="flex cursor-grab items-center gap-2 rounded-control border border-line bg-panel px-2 py-1.5 text-xs text-ink shadow-card transition-colors duration-150 hover:border-accent/50 active:cursor-grabbing"
                >
                  <UrgencyDot urgency={o.urgency} />
                  <span className="min-w-0 flex-1">
                    <b className="font-mono font-semibold">{o.partNumber}</b> ·{" "}
                    <span className="tabular">{fmtInt(o.quantity)}</span> pz · molde{" "}
                    {o.dieId !== null ? (
                      <span className="font-mono">{o.dieId}</span>
                    ) : (
                      <span className="text-warn">sin elegir</span>
                    )}
                    {o.dueDate && <> · para el {fmtDay(o.dueDate)}</>}
                  </span>
                  <OrderActions o={o} onEdit={() => setEditing(o)} onRemove={() => remove(o)} />
                </div>
              ))}
              {unassigned.length === 0 && (
                <p className="px-1 py-1 text-xs text-ink-3">
                  {q ? "Ninguna coincide con la búsqueda." : "Todas las órdenes tienen máquina."}
                </p>
              )}
            </section>
          </div>

          <section className="flex min-w-0 flex-col gap-2 rounded-card border border-line bg-panel p-3 shadow-card">
            {/* level 1: which week, what is shown, and the program actions */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/planeador?semana=${addDays(monday, -7)}`} className={btnSecondary}>
                  <ChevronLeft size={16} aria-hidden />
                  Semana anterior
                </Link>
                <h2 className="px-1 text-base font-semibold whitespace-nowrap text-ink">
                  Semana del {fmtLongDay(monday)}
                </h2>
                <Link href={`/planeador?semana=${addDays(monday, 7)}`} className={btnSecondary}>
                  Semana siguiente
                  <ChevronRight size={16} aria-hidden />
                </Link>
                <Link
                  href="/planeador"
                  className="px-1 text-xs font-semibold text-accent hover:underline"
                >
                  Esta semana
                </Link>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <span className="relative">
                  <Search
                    size={14}
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-3"
                  />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar N° de pieza o N° de molde"
                    aria-label="Buscar N° de pieza o N° de molde"
                    className={`${inputClass} w-60 pl-7!`}
                  />
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className={inputClass}
                  aria-label="Ordenar máquinas"
                >
                  <option value="numero">Máquinas por número</option>
                  <option value="urgencia">Máquinas más urgentes arriba</option>
                </select>
                <button type="button" disabled={busy} onClick={recommended} className={btnPrimary}>
                  <ListOrdered size={16} aria-hidden />
                  Programación recomendada
                </button>
                {previous && previous.id !== restored && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void goBack()}
                    title={`La programación que había el ${previous.takenAtLabel ?? previous.takenAt}, antes de aplicar la recomendada (${previous.orders} órdenes).`}
                    className={btnSecondary}
                  >
                    <Undo2 size={16} aria-hidden />
                    Regresar a la programación anterior
                  </button>
                )}
              </div>
            </div>

            {/* level 2: the state of the program (exceptions, what ran, last change), then the legend */}
            <div className="flex flex-col gap-1.5 border-t border-line pt-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <ExceptionIndicator
                  summary={exceptions}
                  open={showExceptions}
                  onToggle={() => setShowExceptions((v) => !v)}
                />
                {runs.length > 0 && (
                  <span className="font-semibold text-ok">
                    ✓ Corrido esta semana: {fmtInt(ranShots)} disparos
                    {ranPieces > 0 && ` · ${fmtInt(ranPieces)} piezas`}
                    {ranNoCav > 0 && ` (${ranNoCav} corridas sin cavidades: solo disparos)`}
                  </span>
                )}
                {message && <span className="font-semibold text-ok">{message}</span>}
                {undo && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void move(undo.moves, [], "Deshecho.")}
                    className={btnSmall}
                  >
                    <Undo2 size={12} aria-hidden />
                    Deshacer
                  </button>
                )}
                {preview.length > 0 && (
                  <span className="rounded-badge border border-dashed border-accent bg-wait-bg/60 px-1.5 font-semibold text-ink">
                    Proyección de la nueva orden (aún no agregada):{" "}
                    {previewSummary(preview, weekStart, weekEnd)}
                  </span>
                )}
                {q && (
                  <span className="text-ink-3">
                    Búsqueda: {rows.length} máquinas con órdenes que coinciden
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-3">
                <span className="inline-flex items-center gap-1">
                  <span className="font-medium">Urgencia:</span>
                  {URGENCIES.map((u) => (
                    <span
                      key={u}
                      className={`rounded-badge border border-l-[3px] px-1.5 leading-[18px] font-semibold ${BLOCK[u]} ${URGENCY_EDGE[u]}`}
                    >
                      {URGENCY_LABEL[u]}
                    </span>
                  ))}
                </span>
                <span>
                  <b className="font-semibold text-hold">⚠ y contorno rojo</b> = termina después de
                  la fecha requerida
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden
                    className="inline-block h-2.5 w-6 rounded-sm border border-ok/50 bg-ok-bg"
                  />
                  banda verde = lo que corrió de verdad (Symphony; ▶ en curso)
                </span>
                {nowAt !== null && (
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden className="inline-block h-3 w-0.5 bg-accent" />
                    línea azul = ahora ({fmtClock(wallNow)}, hora de planta)
                  </span>
                )}
              </div>
            </div>
            {showExceptions && (
              <ExceptionDetail
                summary={exceptions}
                onShowMold={(dieId) => {
                  setMoldQuery(dieId);
                  setImporting(false);
                  setTab("moldes");
                }}
              />
            )}

            {/* the week scrolls sideways inside its panel; the machine column stays put */}
            <div className="relative overflow-x-auto rounded-control border border-line">
              <div className="grid min-w-[52rem] grid-cols-[8rem_minmax(0,1fr)] bg-panel text-xs">
                <div className="sticky left-0 z-20 flex items-center bg-surface-2 px-2 py-1 text-[11px] font-semibold text-ink-3">
                  Máquina
                </div>
                <div className="relative grid grid-cols-7">
                  {days.map((d) => (
                    <div
                      key={d}
                      title={isWorkingDay(d) ? undefined : `${fmtDay(d)}: no produce`}
                      className={`truncate border-l border-line/60 px-1 pt-1 text-center whitespace-nowrap ${
                        nowAt !== null ? "pb-4" : "pb-1"
                      } ${
                        !isWorkingDay(d)
                          ? `${OFF_DAY} font-medium text-ink-3`
                          : d === today
                            ? "bg-selected font-semibold text-ink"
                            : "bg-surface-2 font-semibold text-ink"
                      }`}
                    >
                      {fmtDay(d)}
                      {!isWorkingDay(d) && " · no produce"}
                      {d === today && <span className="sr-only"> (hoy)</span>}
                    </div>
                  ))}
                  {nowAt !== null && <NowMarker at={nowAt} label={fmtClock(wallNow)} />}
                </div>
                {rows.map(({ machine, planned }) => (
                  // display:contents keeps the 2-column grid; the group only drives the row hover
                  <div key={machine} className="group contents">
                    <button
                      type="button"
                      onClick={() => toggle(machine)}
                      aria-expanded={open.has(machine)}
                      className={`sticky left-0 z-10 flex items-center gap-1 border-t border-line bg-panel px-1.5 text-left transition-colors duration-150 group-hover:bg-hover ${
                        planned.length || runsOf(machine).length
                          ? "font-semibold text-ink"
                          : "text-ink-3"
                      }`}
                      title={planned.length ? "Ver su programación" : "Sin programación"}
                    >
                      {open.has(machine) ? (
                        <ChevronDown size={14} aria-hidden className="shrink-0 text-ink-3" />
                      ) : (
                        <ChevronRight size={14} aria-hidden className="shrink-0 text-ink-3" />
                      )}
                      <span className="font-mono text-xs whitespace-nowrap">{machine}</span>
                      {planned.length > 0 && (
                        <span className="tabular rounded-badge bg-surface-2 px-1 text-[10px] leading-4 font-semibold text-ink">
                          {planned.length}
                        </span>
                      )}
                      {planned.some((p) => p.late) && (
                        <TriangleAlert
                          size={12}
                          className="shrink-0 text-hold"
                          aria-label="Órdenes que terminan tarde"
                        />
                      )}
                      {planned.some((p) => p.problem) && (
                        <span className="font-bold text-warn" title="Órdenes sin rate">
                          ?
                        </span>
                      )}
                    </button>
                    <div className="relative h-11 border-t border-line transition-colors duration-150 group-hover:bg-hover">
                      <div className="absolute inset-0 grid grid-cols-7">
                        {days.map((d) => (
                          <div
                            key={d}
                            onDragOver={allowDrop}
                            onDrop={dropOn(machine, d)}
                            className={`border-l border-line/60 ${
                              !isWorkingDay(d) ? OFF_DAY : d === today ? "bg-selected/40" : ""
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
                      {nowAt !== null && <NowLine at={nowAt} />}
                    </div>
                    {open.has(machine) && (
                      <div className="col-span-2 flex flex-col gap-2 border-t border-line bg-canvas p-2">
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
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

/**
 * The plant's current instant across a machine row: a 2px Argos-blue line. It never takes the
 * mouse (drag & drop goes through it) and does not animate.
 */
function NowLine({ at }: { at: number }) {
  return (
    <div
      aria-hidden
      style={{ left: `${at * 100}%` }}
      className="pointer-events-none absolute inset-y-0 z-[5] w-0.5 -translate-x-1/2 bg-accent"
    />
  );
}

/** The "now" label under the day names, on the line's position (kept inside the week's edges). */
function NowMarker({ at, label }: { at: number; label: string }) {
  const shift = at < 0.03 ? "" : at > 0.97 ? "-translate-x-full" : "-translate-x-1/2";
  return (
    <span
      style={{ left: `${at * 100}%` }}
      className={`tabular pointer-events-none absolute bottom-0.5 z-[5] rounded-badge bg-accent px-1 text-[10px] leading-3.5 font-semibold text-brand-ink ${shift}`}
    >
      <span className="sr-only">Ahora, hora de planta: </span>
      {label}
    </span>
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
  const title = orderTitle(p);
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
              className={`absolute top-1 h-6 cursor-grab overflow-hidden rounded-badge border border-l-[3px] px-1 text-[11px] leading-[22px] font-semibold whitespace-nowrap active:cursor-grabbing ${BLOCK[o.urgency]} ${URGENCY_EDGE[o.urgency]} ${
                p.late ? "ring-2 ring-edge-critical ring-offset-1 ring-offset-panel" : ""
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

/** Everything known of a planned order, for its bars' tooltip (the queue table shows the same). */
function orderTitle(p: Planned): string {
  const o = p.order;
  return [
    `#${o.id} · ${o.partNumber}${o.shopOrder ? ` (SO ${o.shopOrder})` : ""}`,
    `Molde ${o.dieId ?? "sin elegir"} · ${fmtInt(o.quantity)} pz · ${o.machine ?? "sin máquina"}`,
    p.start !== null && p.end !== null
      ? `Inicia ${fmtWhen(p.start)} → termina ${fmtWhen(p.end)}` +
        (p.hours !== null ? ` (${fmtHours(p.hours)})` : "")
      : null,
    `Se necesita: ${o.dueDate ? fmtDay(o.dueDate) : "sin fecha requerida"} · urgencia ${URGENCY_LABEL[o.urgency]}`,
    p.rate ? `Rate: ${fmtRate(p.rate)}` : p.problem,
    p.problem && p.rate ? p.problem : null,
    p.late ? "⚠ TERMINA TARDE: después de la fecha requerida" : null,
    o.note ? `Nota: ${o.note}` : null,
    "Clic: ver la cola de la máquina",
  ]
    .filter(Boolean)
    .join("\n");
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
              className={`absolute top-1 h-6 overflow-hidden rounded-badge border border-dashed border-accent bg-panel/75 px-1.5 text-[11px] leading-[22px] font-semibold whitespace-nowrap text-ink ${
                p.late ? "ring-2 ring-edge-critical ring-offset-1 ring-offset-panel" : ""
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
      <p className="px-1 text-xs text-ink-3">
        {machine} no tiene programación. Arrastra una orden a uno de sus días.
      </p>
    );
  return (
    <div className="relative overflow-x-auto rounded-control border border-line bg-panel">
      <table className={table.table}>
        <thead className="bg-surface-2">
          <tr>
            <th className={table.th}>
              <span className="sr-only">Mover</span>
            </th>
            <th className={table.th}>#</th>
            <th className={table.th}>Pieza</th>
            <th className={table.th}>Molde</th>
            <th className={table.thNum}>Piezas</th>
            <th className={table.th}>Rate</th>
            <th className={table.thNum}>Tiempo</th>
            <th className={table.th}>Inicia</th>
            <th className={table.th}>Termina</th>
            <th className={table.th}>Se necesita</th>
            <th className={table.th}>Urgencia</th>
            <th className={table.th} />
          </tr>
        </thead>
        <tbody>
          {planned.map((p, i) => (
            <tr
              key={p.order.id}
              className={`border-b border-line last:border-b-0 ${p.late ? "bg-hold-bg" : "hover:bg-hover"} ${matches(p.order) ? "" : "opacity-40"}`}
            >
              <td className="px-1 py-1 whitespace-nowrap">
                <button
                  type="button"
                  disabled={busy || i === 0}
                  onClick={() => onShift(i, -1)}
                  className="rounded-badge p-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Antes"
                  aria-label="Antes"
                >
                  <ArrowUp size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={busy || i === planned.length - 1}
                  onClick={() => onShift(i, 1)}
                  className="rounded-badge p-0.5 text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Después"
                  aria-label="Después"
                >
                  <ArrowDown size={14} aria-hidden />
                </button>
              </td>
              <td className={`${table.td} tabular text-ink-3!`}>{p.order.id}</td>
              <td className={`${table.td} whitespace-nowrap`}>
                <b className={`${table.mono} font-semibold`}>{p.order.partNumber}</b>
                {p.order.shopOrder && (
                  <span className={`${table.mono} ml-1 text-ink-3`}>SO {p.order.shopOrder}</span>
                )}
                {p.order.splitGroup && (
                  <Badge tone="info" className="ml-1" title="Orden repartida entre máquinas">
                    reparto #{p.order.splitGroup}
                  </Badge>
                )}
              </td>
              <td className={`${table.td} ${table.mono}`}>{p.order.dieId ?? "—"}</td>
              <td className={table.tdNum}>{fmtInt(p.order.quantity)}</td>
              <td className={table.td}>
                {p.rate ? (
                  fmtRate(p.rate)
                ) : (
                  <span className="font-semibold text-warn">{p.problem}</span>
                )}
              </td>
              <td className={table.tdNum}>{p.hours === null ? "—" : fmtHours(p.hours)}</td>
              <td className={`${table.td} tabular whitespace-nowrap`}>
                {p.start === null ? "—" : fmtWhen(p.start)}
              </td>
              <td
                className={`${table.td} tabular font-semibold whitespace-nowrap ${p.late ? "text-hold!" : ""}`}
              >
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
              <td className={`${table.td} whitespace-nowrap`}>
                {p.order.dueDate ? fmtDay(p.order.dueDate) : "—"}
                {p.late && <b className="ml-1 font-semibold text-hold">⚠ TARDE</b>}
              </td>
              <td className={table.td}>
                <span
                  className={`inline-flex items-center rounded-badge border px-1.5 leading-[18px] font-semibold ${BLOCK[p.order.urgency]}`}
                >
                  {URGENCY_LABEL[p.order.urgency]}
                </span>
              </td>
              <td className={table.td}>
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
    </div>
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
      <button type="button" onClick={onEdit} className={btnSmall}>
        Editar
      </button>
      <button type="button" onClick={onRemove} className={btnSmallDanger}>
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
      className={`absolute bottom-0.5 h-3 cursor-pointer overflow-hidden rounded-sm border px-1 text-[9px] leading-2.5 font-semibold whitespace-nowrap ${
        r.status === "completado"
          ? "border-ok/50 bg-ok-bg text-ok"
          : "border-dashed border-ok bg-panel text-ok"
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
    <div className="flex flex-col gap-1">
      <p className="px-1 text-xs font-semibold text-ok">Lo que corrió esta semana (Symphony)</p>
      <div className="relative overflow-x-auto rounded-control border border-line bg-panel">
        <table className={table.table}>
          <thead className="bg-surface-2">
            <tr>
              <th className={table.th}>Estado</th>
              <th className={table.th}>Pieza</th>
              <th className={table.th}>Molde</th>
              <th className={table.th}>Desde</th>
              <th className={table.th}>Hasta</th>
              <th className={table.thNum}>Disparos</th>
              <th className={table.thNum}>Cav</th>
              <th className={table.thNum}>Piezas</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.start} className={table.tr}>
                <td className={`${table.td} font-semibold whitespace-nowrap text-ok!`}>
                  {r.status === "completado" ? "✓ Completado" : "▶ En curso"}
                </td>
                <td className={`${table.td} ${table.mono} font-semibold`}>{r.part ?? "—"}</td>
                <td className={`${table.td} ${table.mono}`}>
                  {r.dieId ?? <span className="font-sans text-ink-3">sin registro del molde</span>}
                </td>
                <td className={`${table.td} tabular whitespace-nowrap`}>{fmtWhen(r.start)}</td>
                <td className={`${table.td} tabular whitespace-nowrap`}>{fmtWhen(r.end)}</td>
                <td className={table.tdNum}>{fmtInt(r.shots)}</td>
                <td className={table.tdNum}>{r.cavities ?? "—"}</td>
                <td className={`${table.tdNum} font-semibold`}>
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
      </div>
    </div>
  );
}
