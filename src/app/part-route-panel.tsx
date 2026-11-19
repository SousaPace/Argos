"use client";

import {
  partKey,
  type PartRoute,
  type PartRouteStep,
  type PartRouting,
  type PartRoutes,
} from "@/atlas/part-route";
import { formatQty } from "@/ui/format";
import { production } from "@/symphony/production";
import { modeLabel, statusStyle, type MachineFeed } from "@/symphony/status";
import { routeWith } from "@/atlas/routings";
import type { StepPlace } from "@/plant-map/route-places";

/**
 * Route in Atlas of the part a machine is running (the part number comes from the die cast
 * screen), drawn as a flow, plus the other machines running that same part right now. Opens next
 * to the machine drawer. Read-only: the master route as Atlas has it now.
 */
export function PartRoutePanel({
  part,
  partName,
  routes,
  routing,
  onRouting,
  feed,
  currentSer,
  castOn,
  placeOf,
  slotOf,
  onOpen,
}: {
  /** Part number as the die cast screen reports it. */
  part: string | null;
  partName: string | null;
  routes: PartRoutes;
  /** ERP routing shown when the part has several (null = the first: STANDARD). */
  routing: string | null;
  onRouting: (code: string) => void;
  feed: MachineFeed;
  /** Serial of the machine whose drawer is open. */
  currentSer: string;
  /** Name of that machine ("DCM 12"): where the casting step is drawn. */
  castOn: string;
  /** Where each step is on the plan (official plan only; undefined = old render, not shown). */
  placeOf?: (step: PartRouteStep, prev: PartRouteStep | null) => StepPlace;
  /** Map slot of a machine serial (undefined = not on the map). */
  slotOf: (ser: string) => string | undefined;
  onOpen: (slot: string) => void;
}) {
  const key = partKey(part);
  const atlas = key ? routes[key] : undefined;
  const route = atlas ? routeWith(atlas, routing) : undefined;
  const shown =
    route?.routings?.find((r) => r.code === routing)?.code ?? route?.routings?.[0]?.code;
  return (
    <aside
      aria-label="Ruta de la parte en ATLAS"
      className="flex min-h-0 flex-col gap-2 overflow-hidden rounded border-2 border-ink bg-canvas p-2"
    >
      <header>
        <h2 className="text-xl font-black">Ruta en ATLAS</h2>
        <p className="truncate text-sm font-bold tabular-nums" title={key ?? undefined}>
          {key ?? "Sin número de parte"}
        </p>
        <p
          className="truncate text-xs text-ink-3"
          title={route?.description ?? partName ?? undefined}
        >
          {route?.description ?? partName ?? ""}
        </p>
      </header>
      {!key ? (
        <Note>La pantalla DCM no reporta número de parte para esta máquina.</Note>
      ) : !route ? (
        <Note>
          El número de parte <b>{key}</b> no está en el catálogo de ATLAS.
        </Note>
      ) : route.version === null || route.steps.length === 0 ? (
        <Note>
          <b>{key}</b> está en ATLAS, pero sin ruta vigente.
        </Note>
      ) : (
        <>
          {route.routings && shown && (
            <RoutingTabs routings={route.routings} shown={shown} onPick={onRouting} />
          )}
          <RouteFlow route={route} placeOf={placeOf} castOn={castOn} />
        </>
      )}
      {key && (
        <SamePart part={key} feed={feed} currentSer={currentSer} slotOf={slotOf} onOpen={onOpen} />
      )}
    </aside>
  );
}

/**
 * The part has more than one ERP routing (Atlas merged them into one route): one tab each, the
 * map and the step list follow the one picked.
 */
function RoutingTabs({
  routings,
  shown,
  onPick,
}: {
  routings: PartRouting[];
  shown: string;
  onPick: (code: string) => void;
}) {
  return (
    <div role="tablist" aria-label="Ruta del ERP" className="flex gap-1">
      {routings.map((r) => (
        <button
          key={r.code}
          type="button"
          role="tab"
          aria-selected={r.code === shown}
          onClick={() => onPick(r.code)}
          title={`Ruta ${r.code} del ERP: ${r.steps.length} pasos`}
          className={`rounded border-2 border-ink px-2 py-0.5 text-xs font-black ${
            r.code === shown ? "bg-ink text-white" : "bg-panel text-ink"
          }`}
        >
          {r.code} · {r.steps.length}
        </button>
      ))}
    </div>
  );
}

/** Grid shared by the header and every step: circle · code · name · tags · department. */
const STEP_COLS = "grid grid-cols-[1.25rem_auto_minmax(0,1fr)_auto_2.75rem] items-center gap-x-1.5";

/**
 * One view for every route length (3 to 23 steps in the catalog): a vertical timeline, one line
 * per step. Rows share the panel's height, so short routes spread out and long ones pack down to
 * a single text line, always without scroll. The full step is in the tooltip.
 */
function RouteFlow({
  route,
  placeOf,
  castOn,
}: {
  route: PartRoute;
  placeOf?: (step: PartRouteStep, prev: PartRouteStep | null) => StepPlace;
  castOn: string;
}) {
  const last = route.steps.length - 1;
  return (
    <section className="flex min-h-0 flex-1 flex-col rounded border-2 border-ink bg-panel p-2">
      <h3 className="mb-1 text-sm font-black">
        {route.steps.length} pasos · versión {route.version}
      </h3>
      <div className={`${STEP_COLS} border-b border-line pb-0.5 text-xs text-ink-3`}>
        <span className="text-center">#</span>
        <span className="col-span-3">Proceso</span>
        <span className="text-right">Depto.</span>
      </div>
      <ol className="flex min-h-0 flex-1 flex-col">
        {route.steps.map((s, i) => (
          <li
            key={s.sequence}
            title={stepTitle(s)}
            className={`${STEP_COLS} relative max-h-16 min-h-5 flex-1 text-xs`}
          >
            {/* timeline: line through the circles, from the first to the last */}
            <span
              aria-hidden
              className="absolute left-[0.5625rem] w-0.5 bg-ink-3"
              style={{ top: i === 0 ? "50%" : 0, bottom: i === last ? "50%" : 0 }}
            />
            <span className="relative flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[0.6875rem] font-black text-white tabular-nums">
              {s.sequence}
            </span>
            <span className="font-black tabular-nums">{s.processCode}</span>
            <span className="truncate">
              {s.processName ?? <span className="text-ink-3">sin nombre</span>}
            </span>
            <span className="whitespace-nowrap">
              {placeOf && (
                <PlaceTag place={placeOf(s, route.steps[i - 1] ?? null)} castOn={castOn} />
              )}
              <StepTags step={s} />
            </span>
            <span className="text-right text-ink-3 tabular-nums">{s.department ?? "—"}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Where the step is on the map: on it (cyan, like the drawn path), or why it is not. */
function PlaceTag({ place: p, castOn }: { place: StepPlace; castOn: string }) {
  const onMap =
    p.kind === "place" ||
    p.kind === "cast" ||
    p.kind === "trim" ||
    p.kind === "outside" ||
    p.kind === "receiving" ||
    p.kind === "finishing" ||
    p.kind === "warehouse";
  const text =
    p.kind === "cast" || p.kind === "trim"
      ? castOn
      : p.kind === "pending"
        ? "lugar pendiente"
        : p.kind === "missing"
          ? "no está en plano"
          : p.kind === "warehouse"
            ? "Almacén"
            : p.kind === "outside"
              ? "camión"
              : p.kind === "none"
                ? "—"
                : p.label;
  const title =
    p.kind === "cast" && p.dcm !== castOn
      ? `La ruta dice ${p.dcm}; esta pieza corre ahora en ${castOn}`
      : p.label;
  return (
    <span
      title={title}
      className={`ml-1 rounded px-1 font-bold ${
        onMap ? "border border-ink bg-[#22d3ee] text-ink" : "bg-canvas text-ink-3"
      }`}
    >
      {text}
    </span>
  );
}

function StepTags({ step: s }: { step: PartRouteStep }) {
  return (
    <>
      {s.requiresQualitySeal && (
        <span className="ml-1 rounded bg-wait-bg px-1 font-bold text-wait">Calidad</span>
      )}
      {s.stepClass !== "OPERATIONAL" && (
        <span className="ml-1 rounded bg-warn-bg px-1 font-bold text-warn">
          {STEP_CLASS[s.stepClass]}
        </span>
      )}
    </>
  );
}

function stepTitle(s: PartRouteStep): string {
  return `${s.sequence}. ${s.processCode} ${s.processName ?? "(sin nombre en el catálogo)"}${
    s.department !== null ? ` · departamento ${s.department}` : ""
  }${s.requiresQualitySeal ? " · requiere sello de Calidad" : ""}${
    s.stepClass !== "OPERATIONAL" ? ` · ${STEP_CLASS[s.stepClass]}` : ""
  }`;
}

const STEP_CLASS = { SYSTEM: "sistema", REVIEW_REQUIRED: "revisar" } as const;

/**
 * Every machine the die cast screen says is set up with this part number, running or not, with
 * its shots. Shots, not pieces: the screen has no cavities per die.
 */
function SamePart({
  part,
  feed,
  currentSer,
  slotOf,
  onOpen,
}: {
  part: string;
  feed: MachineFeed;
  currentSer: string;
  slotOf: (ser: string) => string | undefined;
  onOpen: (slot: string) => void;
}) {
  const rows = production(feed)
    .all.filter((r) => partKey(r.machine.part) === part)
    .sort((a, b) => b.shotsToday - a.shotsToday);
  const running = rows.filter((r) => r.shotsLastHour > 0).length;
  const today = rows.reduce((a, r) => a + r.shotsToday, 0);
  const lastHour = rows.reduce((a, r) => a + r.shotsLastHour, 0);
  return (
    <section className="shrink-0 rounded border-2 border-ink bg-panel p-2">
      <h3 className="text-sm font-black">Esta pieza en planta ahora</h3>
      <p className="mb-1 text-xs text-ink-3">
        {rows.length} {rows.length === 1 ? "máquina" : "máquinas"} con este número de parte ·{" "}
        {running} corriendo
      </p>
      <div className="mb-1 grid grid-cols-2 gap-1">
        <Total label="Disparos hoy" value={today} />
        <Total label="Última hora" value={lastHour} />
      </div>
      <ul className="text-xs">
        <li className="grid grid-cols-[1fr_auto_3.5rem_3.5rem] gap-1 px-1 text-ink-3">
          <span>Máquina</span>
          <span />
          <span className="text-right">hoy</span>
          <span className="text-right">últ. h</span>
        </li>
        {rows.map(({ machine, shotsToday, shotsLastHour }) => {
          const s = statusStyle(machine.status);
          const slot = slotOf(machine.ser);
          const current = machine.ser === currentSer;
          return (
            <li key={machine.ser}>
              <button
                type="button"
                disabled={!slot || current}
                onClick={() => slot && onOpen(slot)}
                title={`${machine.name}: ${s.label} · modo ${modeLabel(machine.mode)}${
                  current ? " · máquina abierta" : slot ? " · clic para abrirla" : ""
                }`}
                className={`grid w-full grid-cols-[1fr_auto_3.5rem_3.5rem] items-center gap-1 rounded px-1 text-left tabular-nums ${
                  current ? "bg-canvas" : "enabled:hover:bg-canvas"
                }`}
              >
                <span className="font-black">
                  {machine.name}
                  {current && <span className="ml-1 font-normal text-ink-3">(esta)</span>}
                </span>
                <span
                  className="w-8 rounded border border-ink text-center font-bold"
                  style={{ background: s.color, color: s.ink }}
                >
                  {modeLabel(machine.mode)}
                </span>
                <span className="text-right">{formatQty(shotsToday)}</span>
                <span className="text-right">{formatQty(shotsLastHour)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs text-ink-3">
        Disparos desde las 00:00 (pantalla DCM), no piezas: no registra cavidades por molde.
      </p>
    </section>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded bg-canvas px-2 py-1">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="text-lg font-black tabular-nums">{formatQty(value)}</p>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="rounded border-2 border-ink bg-panel p-2 text-sm">{children}</p>;
}
