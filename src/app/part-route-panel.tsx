"use client";

import {
  partKey,
  type PartRoute,
  type PartRouteStep,
  type PartRouting,
  type PartRoutes,
} from "@/atlas/part-route";
import { formatQty } from "@/ui/format";
import { EmptyState, StatusBadge, segItem, segmented } from "@/ui/kit";
import { production } from "@/symphony/production";
import { modeLabel, statusStyle, type MachineFeed } from "@/symphony/status";
import { routeWith } from "@/atlas/routings";
import type { StepPlace } from "@/plant-map/route-places";
import { ROUTE } from "./route-overlay";

/** White card with a 1px border: every block of the panel. */
const CARD = "rounded-card border border-line bg-panel p-2 shadow-card";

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
      className="flex min-h-0 flex-col gap-2 overflow-hidden rounded-card border border-line bg-canvas p-2 shadow-card"
    >
      <header>
        <h2 className="text-lg font-semibold text-ink">Ruta en ATLAS</h2>
        <p className="truncate font-mono text-sm font-semibold text-ink" title={key ?? undefined}>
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
    <div role="tablist" aria-label="Ruta del ERP" className={`${segmented} self-start`}>
      {routings.map((r) => (
        <button
          key={r.code}
          type="button"
          role="tab"
          aria-selected={r.code === shown}
          onClick={() => onPick(r.code)}
          title={`Ruta ${r.code} del ERP: ${r.steps.length} pasos`}
          className={`${segItem(r.code === shown)} tabular`}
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
    <section className={`flex min-h-0 flex-1 flex-col ${CARD}`}>
      <h3 className="mb-1 text-sm font-semibold text-ink">
        {route.steps.length} pasos · versión {route.version}
      </h3>
      <div
        className={`${STEP_COLS} -mx-2 border-b border-line bg-surface-2 px-2 py-1 text-[11px] font-semibold text-ink-3`}
      >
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
              className="absolute left-[0.5625rem] w-0.5 bg-silver"
              style={{ top: i === 0 ? "50%" : 0, bottom: i === last ? "50%" : 0 }}
            />
            <span className="tabular relative flex h-5 w-5 items-center justify-center rounded-full bg-brand text-[0.6875rem] font-semibold text-brand-ink">
              {s.sequence}
            </span>
            <span className="font-mono text-[11.5px] font-semibold text-ink">{s.processCode}</span>
            <span className="truncate">
              {s.processName ?? <span className="text-ink-3">sin nombre</span>}
            </span>
            <span className="whitespace-nowrap">
              {placeOf && (
                <PlaceTag place={placeOf(s, route.steps[i - 1] ?? null)} castOn={castOn} />
              )}
              <StepTags step={s} />
            </span>
            <span className="tabular text-right text-ink-3">{s.department ?? "—"}</span>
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
      className={`ml-1 rounded-badge px-1 text-[11px] font-semibold ${
        onMap ? "text-ink" : "bg-surface-2 text-ink-3"
      }`}
      // on the map: the same cyan as the route drawn over it
      style={onMap ? { background: ROUTE } : undefined}
    >
      {text}
    </span>
  );
}

function StepTags({ step: s }: { step: PartRouteStep }) {
  return (
    <>
      {s.requiresQualitySeal && (
        <span className="ml-1 rounded-badge bg-wait-bg px-1 text-[11px] font-semibold text-wait">
          Calidad
        </span>
      )}
      {s.stepClass !== "OPERATIONAL" && (
        <span className="ml-1 rounded-badge bg-warn-bg px-1 text-[11px] font-semibold text-warn">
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
    <section className={`shrink-0 ${CARD}`}>
      <h3 className="text-sm font-semibold text-ink">Esta pieza en planta ahora</h3>
      <p className="mb-1 text-xs text-ink-3">
        {rows.length} {rows.length === 1 ? "máquina" : "máquinas"} con este número de parte ·{" "}
        {running} corriendo
      </p>
      <div className="mb-1 grid grid-cols-2 gap-1">
        <Total label="Disparos hoy" value={today} />
        <Total label="Última hora" value={lastHour} />
      </div>
      <ul className="text-xs">
        <li className="grid grid-cols-[1fr_auto_3.5rem_3.5rem] gap-1 border-b border-line px-1 pb-0.5 text-[11px] font-semibold text-ink-3">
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
                className={`tabular grid w-full grid-cols-[1fr_auto_3.5rem_3.5rem] items-center gap-1 rounded-badge px-1 text-left transition-colors duration-150 ${
                  current ? "bg-selected" : "enabled:hover:bg-hover"
                }`}
              >
                <span className="font-semibold text-ink">
                  {machine.name}
                  {current && <span className="ml-1 font-normal text-ink-3">(esta)</span>}
                </span>
                <StatusBadge color={s.color} ink={s.ink} className="w-8" title={s.label}>
                  {modeLabel(machine.mode)}
                </StatusBadge>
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
    <div className="rounded-control border border-line bg-surface-2 px-2 py-1">
      <p className="text-[11px] font-medium text-ink-3">{label}</p>
      <p className="tabular text-lg font-bold text-ink">{formatQty(value)}</p>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className={CARD}>
      <EmptyState>{children}</EmptyState>
    </div>
  );
}
