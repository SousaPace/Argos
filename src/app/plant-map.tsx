"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { partKey, type PartRoutes } from "@/atlas/part-route";
import { routeWith } from "@/atlas/routings";
import type { PlantMap } from "@/atlas/plant";
import { formatQty, formatTime } from "@/ui/format";
import {
  BARRIERS,
  MAIN_LABEL,
  getLabel,
  type LabelStyle,
  type Layout,
  type Piece,
} from "@/editor/layout";
import { BuildingName, ItemView, aabb, LayoutPatterns, PathView, type Box } from "@/editor/render";
import {
  RENDER_GEOMETRY,
  contentBounds,
  geometryFromLayout,
  layoutMachines,
  type SimGeometry,
  type Zone,
} from "@/plant-map/geometry";
import { MACHINES, PLANT_IMAGE, type MachineSlot } from "@/plant-map/layout";
import type { OfficialPlan } from "@/plant-map/official-layout";
import {
  areasFromLayout,
  misplaced,
  racksFromLayout,
  summarize,
  zoneOf,
  type Rack,
  type WarehouseBox,
} from "@/warehouse/racks";
import { TABLE, badgePlacement, tablesArea } from "@/eficiencia/shift";
import { dockFloor, outlinePath, plantOutline } from "@/plant-map/outline";
import { MACHINE_NAMES } from "@/plant-map/machine-names";
import { pastHourShots, production } from "@/symphony/production";
import {
  scrapAlert,
  SCRAP_ALERT_MIN_SHOTS,
  SCRAP_ALERT_RATE,
  type ScrapAlert,
} from "@/symphony/scrap-alert";
import {
  STATUS_CODES,
  modeLabel,
  statusStyle,
  type MachineFeed,
  type MachineStatus,
} from "@/symphony/status";
import { AttentionPanel } from "./attention-panel";
import { DepartmentLoadPanel } from "./department-load-panel";
import { MachineDetail } from "./machine-detail";
import { ZoomControls, usePanZoom } from "./pan-zoom";

/**
 * View the map opens on and calls 100 % (plan coordinates): the main building, from the DCM 43 row
 * to the offices, plus the docks — chosen by the user on 2026-11-13. Always shown whole.
 */
const HOME_VIEW = { x: 847, y: 494, w: 1971, h: 1328 };
import { EfficiencyPanel, ShiftEfficiencyBadge, useShiftEfficiency } from "./shift-efficiency";
import { RackPanel } from "./rack-panel";
import { PartRoutePanel } from "./part-route-panel";
import { Simulation } from "./simulation";
import type { ScrapCause } from "@/symphony/scrap-cause";
import { PalletJacks } from "./pallet-jacks";
import { RouteOverlay, routeStops } from "./route-overlay";
import {
  placeKey,
  RECEIVING_KEYS,
  stepPlace,
  TRUCK_PIECE,
  VIBRADO_KEY,
  VIBRADO_PIECE,
} from "@/plant-map/route-places";

/** Machine status changes often; Atlas positions change with every scan. */
const REFRESH_MS = 15_000;

/** Floor drawn well past the render, so any screen shape is covered (the SVG shows it beyond the viewBox). */
const FLOOR_BOUNDS = {
  x: -PLANT_IMAGE.width * 2,
  y: -PLANT_IMAGE.height * 2,
  width: PLANT_IMAGE.width * 5,
  height: PLANT_IMAGE.height * 5,
};

/** Size of a machine's yellow outline on the render. */
const CELL = { w: 112, h: 96 };

type NamedMachine = {
  slot: MachineSlot;
  /** Its cell on the map (click target, scrap frame, mode badge). */
  box: Box;
  name: string;
  status: MachineStatus | null;
  /** Current shift's scrap when it crosses the plant's alert rule. */
  scrap: ScrapAlert | null;
  /** At least one shot in the past hour: the same "running" as Producción and "Corriendo ahora". */
  running: boolean;
};

/** Mode badge fill of a running machine. */
const RUNNING = "#16a34a";

/** Red of the high scrap alert (the DCM screen's Fault red). */
const ALERT = "#FF0000";

export function PlantMapView({
  data,
  machineStatus,
  scrapCauses,
  routes,
  plan,
  boxes,
  timeZone,
}: {
  data: PlantMap;
  /** Why the scrap, by serial: only machines over 50 % this shift, read from Symphony per shot. */
  scrapCauses: Record<string, ScrapCause>;
  /** Boxes in the finished goods warehouse (captured on /almacen). */
  boxes: WarehouseBox[];
  /** Official layout saved from the editor; null = draw the old render. */
  plan: OfficialPlan | null;
  /** null = the monitoring service did not answer (or is not configured). */
  machineStatus: MachineFeed | null;
  /** Atlas route of each part number the machines are running. */
  routes: PartRoutes;
  timeZone: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);
  // Slot of the machine whose detail is open; its data follows each refresh.
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const close = useCallback(() => setOpenSlot(null), []);
  // Rack whose boxes are shown in the side panel (instead of a machine's detail).
  const [openRack, setOpenRack] = useState<string | null>(null);
  // Slot picked in the machine list, marked on the map so it can be found (click again to clear).
  const [markedSlot, setMarkedSlot] = useState<string | null>(null);
  // The finishing tables' efficiency per mesa, opened from the EFICIENCIA badge.
  const [efficiencyOpen, setEfficiencyOpen] = useState(false);
  // ERP routing picked in the route panel for a part (none = STANDARD); see src/atlas/routings.ts
  const [routingPick, setRoutingPick] = useState<{ part: string; code: string } | null>(null);

  // Every refresh brings the plan again as a new object: keep the same one until it is saved again,
  // so the geometry (and the running simulation) is only rebuilt when the plan really changes.
  const [layout, setLayout] = useState(plan?.layout ?? null);
  if ((plan?.layout.savedAt ?? null) !== (layout?.savedAt ?? null)) setLayout(plan?.layout ?? null);
  // Machines: the "DCM n" pieces of the official layout, or the render's fixed slots.
  const placed = useMemo(
    () =>
      layout
        ? layoutMachines(layout).map((m) => ({
            slot: { id: m.id, x: m.x, y: m.y },
            box: m.box,
            name: m.name,
            ser: m.ser,
          }))
        : MACHINES.flatMap((slot) => {
            const n = MACHINE_NAMES[slot.id];
            const box = {
              x0: slot.x - CELL.w / 2,
              y0: slot.y - CELL.h / 2,
              x1: slot.x + CELL.w / 2,
              y1: slot.y + CELL.h / 2,
            };
            return n
              ? [
                  {
                    slot,
                    box,
                    name: n.name,
                    ser: n.ser as string | null | undefined,
                  },
                ]
              : [];
          }),
    [layout],
  );
  const named: NamedMachine[] = placed.map(({ slot, box, name, ser }) => {
    // the serial the plant gave for that name; a machine the plant did not list (ser undefined)
    // is matched by its name on the DCM screen; null = the screen does not report it
    const status =
      (ser !== null &&
        machineStatus?.machines.find((m) => (ser ? m.ser === ser : m.name === name))) ||
      null;
    return {
      slot,
      box,
      name,
      status,
      scrap: status && machineStatus ? scrapAlert(status, machineStatus.hour) : null,
      running: !!status && pastHourShots(status) > 0,
    };
  });
  const geometry = useMemo(() => (layout ? geometryFromLayout(layout) : null), [layout]);
  const bounds = useMemo(() => (layout ? contentBounds(layout) : null), [layout]);
  const racks = useMemo(() => (layout ? racksFromLayout(layout) : []), [layout]);
  // AD areas (Área 20–24 of the plant's warehouse plan): drawn in their legend color
  const areas = useMemo(() => (layout ? areasFromLayout(layout) : []), [layout]);
  const tables = useMemo(() => (layout ? tablesArea(layout) : null), [layout]);
  // every labeled place of the plan (machines, areas, buildings), for the Atlas route's stops
  const places = useMemo(() => {
    const out = new Map<string, Box>();
    if (!layout) return out;
    for (const i of layout.items) {
      const text = getLabel(i, MAIN_LABEL)?.text;
      if (text?.trim() && !out.has(placeKey(text))) out.set(placeKey(text), aabb(i));
      // the vibrado area has no label: found by its piece
      if (i.piece === VIBRADO_PIECE && !out.has(VIBRADO_KEY)) out.set(VIBRADO_KEY, aabb(i));
    }
    for (const p of layout.paths)
      if (p.kind === "building" && p.name?.trim() && !out.has(placeKey(p.name))) {
        const xs = p.points.map((q) => q.x);
        const ys = p.points.map((q) => q.y);
        out.set(placeKey(p.name), {
          x0: Math.min(...xs),
          y0: Math.min(...ys),
          x1: Math.max(...xs),
          y1: Math.max(...ys),
        });
      }
    return out;
  }, [layout]);
  const placeLabels = useMemo(() => new Set(places.keys()), [places]);
  // the lettered racks as one block: where a route's SHIP step arrives
  const warehouseBlock = useMemo(() => unionBox(racks.map((r) => r.box)), [racks]);
  // outside services go to the trucks at the dock; the inspection after them is Inspección recibo
  const truckBlock = useMemo(
    () => unionBox(layout?.items.filter((i) => i.piece === TRUCK_PIECE).map(aabb) ?? []),
    [layout],
  );
  const receivingBlock = useMemo(
    () => unionBox(RECEIVING_KEYS.flatMap((k) => places.get(k) ?? [])),
    [places],
  );
  // the finishing tables themselves (inside that area), where the pallet-jack workers stop
  const tableBoxes = useMemo(
    () =>
      layout && tables
        ? layout.items
            .filter((i) => i.piece === TABLE)
            .map(aabb)
            .filter(
              (b) =>
                b.x0 >= tables.x0 && b.x1 <= tables.x1 && b.y0 >= tables.y0 && b.y1 <= tables.y1,
            )
        : [],
    [layout, tables],
  );
  const badgeAt = useMemo(
    () => (layout && tables ? badgePlacement(layout, tables) : null),
    [layout, tables],
  );
  const outline = useMemo(() => (layout ? plantOutline(layout) : null), [layout]);
  const dock = useMemo(
    () =>
      layout
        ? dockFloor(
            layout.items.filter((i) => i.piece === "camion").map(aabb),
            layout.paths.filter((p) => p.kind === "wall").map((p) => p.points),
          )
        : null,
    [layout],
  );
  const efficiency = useShiftEfficiency();
  const rackOpen = [...racks, ...areas].find((r) => r.name === openRack);
  const openMachine = (slot: string) => {
    setOpenRack(null);
    setEfficiencyOpen(false);
    setOpenSlot(slot);
  };
  const { svgRef, viewBox, percent, zoomed, svgProps, zoomIn, zoomOut, reset } = usePanZoom(
    bounds
      ? {
          x: bounds.x0,
          y: bounds.y0,
          w: bounds.x1 - bounds.x0,
          h: bounds.y1 - bounds.y0,
        }
      : { x: 0, y: 0, w: PLANT_IMAGE.width, h: PLANT_IMAGE.height },
    bounds ? HOME_VIEW : undefined,
  );
  const open = named.find((m) => m.slot.id === openSlot && m.status);
  // The open machine is framed on the map too, so the drawer and the map read together.
  const marked = open ?? named.find((m) => m.slot.id === markedSlot);
  // the path the open machine's part follows (its Atlas route), on the official plan only
  const openPart = open?.status ? partKey(open.status.part) : null;
  const routing = routingPick && routingPick.part === openPart ? routingPick.code : null;
  const atlasRoute = openPart ? routes[openPart] : undefined;
  const openRoute = atlasRoute ? routeWith(atlasRoute, routing) : undefined;
  const stops =
    plan && openRoute && open
      ? routeStops(openRoute, places, {
          castOn: open.box,
          finishing: tables,
          warehouse: warehouseBlock,
          truck: truckBlock,
          receiving: receivingBlock,
        })
      : [];

  return (
    <div
      className={`grid h-[calc(100dvh-4rem)] min-h-[32rem] gap-3 ${
        open ? "grid-cols-[1fr_32rem_24rem]" : "grid-cols-[1fr_36rem]"
      }`}
    >
      <div
        className="relative min-h-0 overflow-hidden rounded border-2 border-ink"
        style={{ background: "#383632" }}
      >
        <svg
          ref={svgRef}
          viewBox={viewBox}
          {...svgProps}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
          role="img"
          aria-label="Mapa de planta con el estado de las máquinas"
        >
          <defs>
            {/* Floor outside the plant (measured on the render: 25.6 × 27.3 px tiles, faint lines). */}
            <pattern
              id="floor"
              x={7.8}
              y={11.6}
              width={25.6}
              height={27.3}
              patternUnits="userSpaceOnUse"
            >
              <rect width={25.6} height={27.3} fill="#383632" />
              <path d="M0 0.6H25.6M0.6 0V27.3" stroke="#3e3d39" strokeWidth={1.2} />
            </pattern>
            {/* concrete floor inside the walls: a seamless texture tile (scripts/editor/make-floor-texture.mjs) */}
            <pattern id="concrete" width={384} height={384} patternUnits="userSpaceOnUse">
              <image href="/plant/floor.webp?v=3" width={384} height={384} />
            </pattern>
            <LayoutPatterns />
            {/* Fade the render's edges into the floor so the seam doesn't show. */}
            <filter id="edge-blur" x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur stdDeviation={10} />
            </filter>
            <mask id="edge-fade" maskUnits="userSpaceOnUse">
              <rect
                x={20}
                y={20}
                width={PLANT_IMAGE.width - 40}
                height={PLANT_IMAGE.height - 40}
                fill="#fff"
                filter="url(#edge-blur)"
              />
            </mask>
          </defs>
          {/* gridded floor outside, plain gray inside the plant's walls (2026-11-09, plant request:
              the same gray as the "camino gris" paths, which may then not show) */}
          <rect {...FLOOR_BOUNDS} fill="url(#floor)" />
          {outline && <path d={outlinePath(outline)} fill="url(#concrete)" />}
          {/* the shipping docks are floor too, though outside the walls' ring */}
          {dock && (
            <rect
              x={dock.x0}
              y={dock.y0}
              width={dock.x1 - dock.x0}
              height={dock.y1 - dock.y0}
              fill="url(#concrete)"
            />
          )}
          {plan ? (
            <OfficialLayout
              layout={layout ?? plan.layout}
              pieces={plan.pieces}
              machines={named}
              offline={machineStatus === null}
            />
          ) : (
            <image
              href={PLANT_IMAGE.src}
              width={PLANT_IMAGE.width}
              height={PLANT_IMAGE.height}
              mask="url(#edge-fade)"
            />
          )}
          {named.map((m) => (
            <MachineOverlay
              key={m.slot.id}
              machine={m}
              offline={machineStatus === null}
              drawName={!plan}
              onOpen={() => openMachine(m.slot.id)}
            />
          ))}
          {/* a plan without forklift lanes has nothing to drive on: no simulation */}
          {!plan ? (
            <Simulation />
          ) : (
            geometry && (
              <>
                <SimulationOn geometry={geometry} bounds={bounds} />
                {tableBoxes.length > 0 && <PalletJacks tables={tableBoxes} />}
              </>
            )
          )}
          {racks.map((r) => (
            <RackBadge
              key={r.name}
              rack={r}
              boxes={boxes}
              selected={r.name === openRack}
              onOpen={() => {
                setOpenSlot(null);
                setEfficiencyOpen(false);
                setOpenRack((cur) => (cur === r.name ? null : r.name));
              }}
            />
          ))}
          {areas.map((r) => (
            <AreaBadge
              key={r.name}
              area={r}
              boxes={boxes}
              selected={r.name === openRack}
              onOpen={() => {
                setOpenSlot(null);
                setEfficiencyOpen(false);
                setOpenRack((cur) => (cur === r.name ? null : r.name));
              }}
            />
          ))}
          {badgeAt && (
            <ShiftEfficiencyBadge
              at={badgeAt}
              state={efficiency}
              selected={efficiencyOpen}
              onOpen={() => {
                setOpenSlot(null);
                setOpenRack(null);
                setEfficiencyOpen((cur) => !cur);
              }}
            />
          )}
          {stops.length > 0 && <RouteOverlay stops={stops} aisles={geometry?.aisles ?? []} />}
          {marked && <MachineMarker box={marked.box} />}
        </svg>
        <ZoomControls
          percent={percent}
          zoomed={zoomed}
          onIn={zoomIn}
          onOut={zoomOut}
          onReset={reset}
        />
        <p className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-1 text-xs font-semibold text-ink">
          {machineStatus === null
            ? "Sin conexión con la pantalla de máquinas (DCM): estado no disponible."
            : "Estado de máquinas: pantalla DCM, en vivo."}{" "}
          {plan?.layout.savedAt
            ? `Plano oficial del ${formatTime(plan.layout.savedAt, timeZone)}. `
            : ""}
          Montacargas y personas = simulación. Actualizado {formatTime(data.generatedAt, timeZone)}{" "}
          · cada 15 s.
        </p>
      </div>

      {/* Machine detail opens as a drawer in the panel's place: the map shrinks, never covered. */}
      {/* ...and the Atlas route of the part it is running opens right beside it. */}
      {efficiencyOpen ? (
        <EfficiencyPanel state={efficiency} onClose={() => setEfficiencyOpen(false)} />
      ) : rackOpen ? (
        <RackPanel rack={rackOpen} boxes={boxes} onClose={() => setOpenRack(null)} />
      ) : open?.status && machineStatus ? (
        <>
          <MachineDetail
            name={open.name}
            status={open.status}
            scrap={open.scrap}
            cause={scrapCauses[open.status.ser] ?? null}
            hour={machineStatus.hour}
            timeZone={timeZone}
            onClose={close}
          />
          <PartRoutePanel
            part={open.status.part}
            partName={open.status.partName}
            routes={routes}
            routing={routing}
            onRouting={(code) => openPart && setRoutingPick({ part: openPart, code })}
            feed={machineStatus}
            currentSer={open.status.ser}
            castOn={open.name}
            placeOf={plan ? (step, prev) => stepPlace(step, placeLabels, prev) : undefined}
            slotOf={(ser) => named.find((m) => m.status?.ser === ser)?.slot.id}
            onOpen={openMachine}
          />
        </>
      ) : (
        <aside className="flex min-h-0 flex-col gap-2 overflow-hidden">
          {/* Wide panel (the map is bounded by height, so it loses no size): lists in several
              columns, so everything fits on one screen. Every box keeps its full height
              (shrink-0): content never spills out of its frame. The Atlas load counters (en piso,
              HOLD, pre-almacén, almacén) were removed on 2026-10-30: Atlas has no real loads yet;
              "Atención operativa" takes their place. */}
          <AttentionPanel
            feed={machineStatus}
            causes={scrapCauses}
            now={Date.parse(data.generatedAt)}
            slotOf={(ser) => named.find((m) => m.status?.ser === ser)?.slot.id}
            marked={markedSlot}
            onMark={(slot) => setMarkedSlot((cur) => (cur === slot ? null : slot))}
          />
          {machineStatus && (
            <RunningNow
              feed={machineStatus}
              machines={named}
              routes={routes}
              onOpen={openMachine}
            />
          )}
          <MachineList
            machines={named}
            offline={machineStatus === null}
            timeZone={timeZone}
            marked={markedSlot}
            onMark={(slot) => setMarkedSlot((cur) => (cur === slot ? null : slot))}
          />
          <PlantAndLegend
            machines={named.length}
            zones={plan ? (geometry?.zones ?? []) : RENDER_GEOMETRY.zones}
          />
          {machineStatus && (
            <DepartmentLoadPanel running={production(machineStatus).running} routes={routes} />
          )}
          {racks.length > 0 && <WarehouseTotals racks={racks} boxes={boxes} />}
          {machineStatus && <DayTotals feed={machineStatus} />}
        </aside>
      )}
    </div>
  );
}

/**
 * The official layout as drawn in the editor (same drawing code), read-only. Each machine's own
 * label takes its live status color, where the plant placed and styled it.
 */
/** The box around all of `boxes` (null when there are none). */
function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  return {
    x0: Math.min(...boxes.map((b) => b.x0)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y1: Math.max(...boxes.map((b) => b.y1)),
  };
}

function OfficialLayout({
  layout,
  pieces: pieceList,
  machines,
  offline,
}: {
  layout: Layout;
  pieces: Piece[];
  machines: NamedMachine[];
  offline: boolean;
}) {
  const pieces = new Map(pieceList.map((p) => [p.id, p]));
  const byItem = new Map(machines.map((m) => [m.slot.id, m]));
  const statusLook = (m: NamedMachine): Partial<LabelStyle> => {
    const s = m.status ? statusStyle(m.status.status) : null;
    return s
      ? { bg: s.color, color: s.ink, border: "#0f1419" }
      : // no data: white tag, as on the old map (offline or not reported by the DCM screen)
        {
          bg: "#ffffffe6",
          color: offline ? "#9aa4ae" : "#0f1419",
          border: "#0f1419",
        };
  };
  const buildings = layout.paths.filter((p) => p.kind === "building");
  return (
    <g>
      {buildings
        .filter((p) => !p.above)
        .map((p) => (
          <PathView key={p.id} p={p} editable={false} />
        ))}
      {/* forklift lanes are not drawn on the live map (2026-11-04, at the plant's request): the
          simulated forklifts still drive on them */}
      {layout.paths
        .filter((p) => p.kind === "walk" || p.kind === "gray" || p.kind === "yellow")
        .map((p) => (
          <PathView key={p.id} p={p} editable={false} />
        ))}
      {layout.items.map((i) => {
        const m = byItem.get(i.id);
        return (
          <ItemView
            key={i.id}
            i={i}
            piece={pieces.get(i.piece)}
            editable={false}
            mainStyle={m && statusLook(m)}
          />
        );
      })}
      {layout.paths
        .filter((p) => BARRIERS.includes(p.kind))
        .map((p) => (
          <PathView key={p.id} p={p} editable={false} />
        ))}
      {buildings
        .filter((p) => p.above)
        .map((p) => (
          <PathView key={p.id} p={p} editable={false} />
        ))}
      {buildings.map((p) => (
        <BuildingName key={`n-${p.id}`} p={p} />
      ))}
    </g>
  );
}

/** Forklift / people simulation on the official layout's lanes (or the render's aisles). */
function SimulationOn({ geometry, bounds }: { geometry: SimGeometry; bounds: Box | null }) {
  return (
    <Simulation
      geometry={geometry}
      hintAt={bounds ? { x: (bounds.x0 + bounds.x1) / 2, y: bounds.y0 + 8 } : undefined}
    />
  );
}

/**
 * A warehouse rack row drawn as a progress bar (idea of the plant, 2026-11-04): its frame is the
 * whole capacity and it fills from the left with the share in use (77 of 360 → 21 %). No text on
 * the map (the plant wants only the bar and the rack's own labels): the numbers are in the hover
 * tooltip, and a click opens its boxes by side and part number.
 */
function RackBadge({
  rack,
  boxes,
  selected,
  onOpen,
}: {
  rack: Rack;
  boxes: WarehouseBox[];
  selected: boolean;
  onOpen: () => void;
}) {
  const s = summarize(rack, boxes);
  const { x0, y0, x1, y1 } = rack.box;
  const h = y1 - y0;
  const used = Math.min(1, s.capacity ? s.total / s.capacity : 0);
  const pct = Math.round(used * 100);
  const free = Math.max(0, s.capacity - s.total);
  const wrong = boxes.filter((b) => b.rack === rack.name && misplaced(b)).length;
  const sides =
    s.bySide
      .map((x) => `${x.side} ${x.total}/${x.capacity} (${zoneOf(rack.name, x.side)?.label ?? "—"})`)
      .join(" | ") +
    (s.incomplete ? ` · ⚠ ${s.incomplete} incompl.` : "") +
    (wrong ? ` · ⚠ ${wrong} fuera de zona` : "");
  return (
    <g
      role="button"
      tabIndex={0}
      className="cursor-pointer"
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen()}
    >
      <title>{`Rack ${rack.name}: ${s.total} de ${s.capacity} cajas (${pct} %) · ${free} libres · FG ${s.fg} · WIP ${s.wip} · ${sides} · clic para ver qué tiene`}</title>
      {/* the bar: filled share over the racks, then the frame (= 100 %) on top */}
      {/* click target: the whole row (nearly invisible, so the racks keep their look) */}
      <rect x={x0} y={y0} width={x1 - x0} height={h} fill="#0f1419" fillOpacity={0.01} />
      <rect
        x={x0}
        y={y0}
        width={(x1 - x0) * used}
        height={h}
        fill="#38bdf8"
        fillOpacity={0.45}
        pointerEvents="none"
      />
      {used > 0 && used < 1 && (
        // edge of the fill, so the level reads at a glance
        <line
          x1={x0 + (x1 - x0) * used}
          y1={y0}
          x2={x0 + (x1 - x0) * used}
          y2={y1}
          stroke="#ffffff"
          strokeWidth={3}
          pointerEvents="none"
        />
      )}
      <rect
        x={x0}
        y={y0}
        width={x1 - x0}
        height={h}
        rx={3}
        fill="none"
        stroke={selected ? "#ffffff" : "#38bdf8"}
        strokeWidth={selected ? 6 : 4}
        pointerEvents="none"
      />
      {/* the percentage, at the right end of the bar (the rack letters sit at each rack's middle) */}
      <text
        x={x1 - 10}
        y={y0 + h / 2}
        textAnchor="end"
        dominantBaseline="central"
        fontSize={Math.round(h * 0.42)}
        fontWeight={900}
        fill="#ffffff"
        stroke="#0f1419"
        strokeWidth={5}
        paintOrder="stroke"
        pointerEvents="none"
      >
        {pct} %
      </text>
    </g>
  );
}

/**
 * An AD area of the warehouse (2026-11-17): its box count at the right end (its capacity is not
 * known yet, so no bar) and a frame only while it is open; no colors of its own (the plant asked
 * for the map without them). Click opens what it holds, like a rack.
 */
function AreaBadge({
  area,
  boxes,
  selected,
  onOpen,
}: {
  area: Rack;
  boxes: WarehouseBox[];
  selected: boolean;
  onOpen: () => void;
}) {
  const z = zoneOf(area.name, area.name);
  const mine = boxes.filter((b) => b.rack === area.name);
  const wrong = mine.filter((b) => misplaced(b)).length;
  const fg = mine.filter((b) => b.kind === "FG").length;
  const { x0, y0, x1, y1 } = area.box;
  const parts = area.parts ?? [area.box];
  const big = parts.reduce((a, b) =>
    (b.y1 - b.y0) * (b.x1 - b.x0) > (a.y1 - a.y0) * (a.x1 - a.x0) ? b : a,
  );
  const size = Math.max(
    14,
    Math.min(26, Math.round(Math.min(big.y1 - big.y0, big.x1 - big.x0) * 0.4)),
  );
  return (
    <g
      role="button"
      tabIndex={0}
      className="cursor-pointer"
      onClick={onOpen}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen()}
    >
      <title>{`${area.name} · ${z?.label ?? "función sin definir"}: ${mine.length} cajas (FG ${fg} · WIP ${mine.length - fg})${wrong ? ` · ⚠ ${wrong} fuera de zona` : ""} · capacidad sin definir · clic para ver qué tiene`}</title>
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="#0f1419" fillOpacity={0.01} />
      {selected &&
        parts.map((b) => (
          <rect
            key={`${b.x0},${b.y0}`}
            x={b.x0}
            y={b.y0}
            width={b.x1 - b.x0}
            height={b.y1 - b.y0}
            rx={3}
            fill="none"
            stroke="#ffffff"
            strokeWidth={6}
            pointerEvents="none"
          />
        ))}
      {mine.length > 0 && (
        <text
          x={big.x1 - 8}
          y={big.y1 - 6}
          textAnchor="end"
          fontSize={size}
          fontWeight={900}
          fill={wrong ? "#facc15" : "#ffffff"}
          stroke="#0f1419"
          strokeWidth={5}
          paintOrder="stroke"
          pointerEvents="none"
        >
          {wrong ? "⚠ " : ""}
          {mine.length}
        </text>
      )}
    </g>
  );
}

/** Named machine: name tag in its status color and mode badge (like the DCM screen). */
function MachineOverlay({
  machine,
  offline,
  drawName,
  onOpen,
}: {
  machine: NamedMachine;
  offline: boolean;
  /** Old render: draw the name tag over its "M". The official layout draws its own label. */
  drawName: boolean;
  onOpen: () => void;
}) {
  const { slot, box, name, status, scrap } = machine;
  const x = box.x0;
  const y = box.y0;
  const cell = { w: box.x1 - box.x0, h: box.y1 - box.y0 };
  const s = status ? statusStyle(status.status) : null;
  const color = s?.color ?? "#9aa4ae";
  const title =
    status && s
      ? `${name}: ${machine.running ? "corriendo · " : ""}${s.label} · modo ${modeLabel(status.mode)} · ciclo ${status.cycleTime.toFixed(1)} s · perf. ${Math.round(status.perf * 100)}%${status.partName ? ` · ${status.partName}` : ""}`
      : `${name}: ${offline ? "sin conexión con la pantalla DCM" : "no aparece en la pantalla DCM"}`;
  return (
    <g
      {...(status && {
        role: "button",
        tabIndex: 0,
        className: "cursor-pointer",
        onClick: onOpen,
        onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && onOpen(),
      })}
    >
      <title>
        {status
          ? `${title}${scrap ? ` · ${scrapText(scrap)}` : ""} · clic para ver detalle`
          : title}
      </title>
      {/* invisible click target: the whole machine */}
      <rect x={x} y={y} width={cell.w} height={cell.h} fill="transparent" />
      {/* name tag over the render's "M" */}
      {drawName && (
        <>
          <rect
            x={slot.x - 36}
            y={slot.y + 24}
            width={72}
            height={22}
            rx={4}
            fill={status ? color : "#ffffffe6"}
            stroke="#0f1419"
            strokeWidth={2}
            strokeDasharray={status ? undefined : "5 3"}
          />
          <text
            x={slot.x}
            y={slot.y + 40}
            textAnchor="middle"
            fontSize={15}
            fontWeight={900}
            fill={s?.ink ?? "#0f1419"}
          >
            {name}
          </text>
        </>
      )}
      {scrap && (
        <g pointerEvents="none">
          <rect
            x={x}
            y={y}
            width={cell.w}
            height={cell.h}
            rx={6}
            fill="none"
            stroke={ALERT}
            strokeWidth={5}
          />
          <rect
            x={x - 2}
            y={y - 2}
            width={84}
            height={22}
            rx={4}
            fill={ALERT}
            stroke="#0f1419"
            strokeWidth={2}
          />
          <text
            x={x + 40}
            y={y + 14}
            textAnchor="middle"
            fontSize={13}
            fontWeight={900}
            fill="#ffffff"
          >
            SCRAP {Math.round(scrap.rate * 100)}%
          </text>
        </g>
      )}
      {status && (
        <g transform={`translate(${x + cell.w - 14} ${y + 14})`}>
          {/* green = running, so the running machines stand out at a glance */}
          <circle
            r={14}
            fill={machine.running ? RUNNING : "#ffffff"}
            stroke="#0f1419"
            strokeWidth={2}
          />
          <text
            y={5}
            textAnchor="middle"
            fontSize={12}
            fontWeight={900}
            fill={machine.running ? "#ffffff" : "#0f1419"}
          >
            {modeLabel(status.mode)}
          </text>
        </g>
      )}
    </g>
  );
}

/** Marks the machine picked in the list: pulsing ring around its cell, drawn above everything. */
function MachineMarker({ box: b }: { box: Box }) {
  const pad = 10;
  const box = {
    x: b.x0 - pad,
    y: b.y0 - pad,
    width: b.x1 - b.x0 + pad * 2,
    height: b.y1 - b.y0 + pad * 2,
    rx: 10,
    fill: "none",
  };
  return (
    <g pointerEvents="none">
      <rect {...box} stroke="#0f1419" strokeWidth={12} />
      <rect {...box} stroke="#ffffff" strokeWidth={6} />
      <rect {...box} stroke="#ffffff" strokeWidth={4}>
        <animate attributeName="stroke-width" values="4;26;4" dur="1.2s" repeatCount="indefinite" />
        <animate
          attributeName="stroke-opacity"
          values="0.9;0;0.9"
          dur="1.2s"
          repeatCount="indefinite"
        />
      </rect>
    </g>
  );
}

/**
 * Machines running right now and the part number each one runs. "Running" = at least one shot in
 * the past hour, the same rule as Producción ("Máquinas corriendo"). Click opens the machine and
 * its route in Atlas.
 */
function RunningNow({
  feed,
  machines,
  routes,
  onOpen,
}: {
  feed: MachineFeed;
  machines: NamedMachine[];
  routes: PartRoutes;
  onOpen: (slot: string) => void;
}) {
  const { running, machineCount } = production(feed);
  const rows = running
    .map(({ machine }) => {
      const named = machines.find((m) => m.status?.ser === machine.ser);
      return { machine, slot: named?.slot, scrap: named?.scrap ?? null };
    })
    .sort(
      (a, b) => Number(/\d+/.exec(a.machine.name)?.[0]) - Number(/\d+/.exec(b.machine.name)?.[0]),
    );
  return (
    <PanelBox
      title={`Corriendo ahora: ${running.length} de ${machineCount} en Symphony · número de parte`}
    >
      {rows.length === 0 ? (
        <p className="text-xs text-ink-3">Ninguna máquina con disparos en la última hora.</p>
      ) : (
        // 4 columns when many machines run (the most seen in a day is 24), so nothing is pushed off
        <ul
          className={`grid gap-x-2 gap-y-px text-xs ${rows.length > 18 ? "grid-cols-4" : "grid-cols-3"}`}
        >
          {rows.map(({ machine, slot, scrap }) => {
            const pn = partKey(machine.part);
            const inAtlas = !!pn && !!routes[pn];
            return (
              <li key={machine.ser}>
                <button
                  type="button"
                  disabled={!slot}
                  onClick={() => slot && onOpen(slot.id)}
                  title={`${machine.name}: ${pn ?? "sin número de parte"}${machine.partName ? ` · ${machine.partName}` : ""} · ${
                    inAtlas ? "con ruta en ATLAS" : "no está en ATLAS"
                  }${scrap ? ` · ${scrapText(scrap)}` : ""}${slot ? " · clic para ver detalle y ruta" : ""}`}
                  className="grid w-full grid-cols-[3.25rem_1fr] items-center gap-1 rounded px-1 text-left enabled:hover:bg-canvas"
                >
                  <span className={`font-black ${scrap ? "text-hold" : ""}`}>{machine.name}</span>
                  <span className={`truncate tabular-nums ${inAtlas ? "" : "text-ink-3"}`}>
                    {pn ?? "—"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {/* With many machines running the list takes the room of this note (still in the tooltip). */}
      {rows.length <= 18 && (
        <p
          className="mt-1 truncate text-xs text-ink-3"
          title={`Rojo = scrap ≥ ${Math.round(SCRAP_ALERT_RATE * 100)} % del turno actual, evaluado desde ${SCRAP_ALERT_MIN_SHOTS} disparos`}
        >
          Gris = parte sin ruta en ATLAS ·{" "}
          <span className="font-bold text-hold">Rojo = scrap alto</span> (≥{" "}
          {Math.round(SCRAP_ALERT_RATE * 100)} % del turno)
        </p>
      )}
    </PanelBox>
  );
}

function MachineList({
  machines,
  offline,
  timeZone,
  marked,
  onMark,
}: {
  machines: NamedMachine[];
  offline: boolean;
  timeZone: string;
  /** Slot currently marked on the map. */
  marked: string | null;
  onMark: (slot: string) => void;
}) {
  // Sorted by DCM number so a machine is easy to find; four columns of compact chips (status
  // color + mode, like the map labels) so all 36 fit without scroll. Full status in the tooltip.
  const sorted = [...machines].sort(
    (a, b) => Number(/\d+/.exec(a.name)?.[0]) - Number(/\d+/.exec(b.name)?.[0]),
  );
  return (
    <PanelBox title={`Máquinas (${machines.length}) · clic para señalar en el mapa`}>
      {offline && (
        <p className="mb-1 text-xs font-bold text-hold">Sin conexión con la pantalla DCM.</p>
      )}
      <ul className="grid grid-cols-4 gap-x-1 gap-y-px text-xs">
        {sorted.map(({ slot, name, status, scrap }) => {
          const s = status ? statusStyle(status.status) : null;
          const isMarked = marked === slot.id;
          const detail = status
            ? `${s?.label} · modo ${modeLabel(status.mode)} · ${status.cycleTime.toFixed(1)} s · ${Math.round(status.perf * 100)}%${
                status.lastShot ? ` · último disparo ${formatTime(status.lastShot, timeZone)}` : ""
              }${scrap ? ` · ${scrapText(scrap)}` : ""}`
            : "no aparece en la pantalla DCM";
          return (
            <li key={slot.id}>
              <button
                type="button"
                aria-pressed={isMarked}
                title={`${name}: ${detail} · ${isMarked ? "quitar marca del mapa" : "señalar en el mapa"}`}
                onClick={() => onMark(slot.id)}
                className={`grid w-full grid-cols-[1fr_2.25rem] items-center gap-1 rounded px-1 text-left ${
                  isMarked ? "bg-ink text-white" : "hover:bg-canvas"
                }`}
              >
                <span className={`font-black ${scrap && !isMarked ? "text-hold" : ""}`}>
                  {name}
                </span>
                <span
                  className={`rounded border border-ink text-center font-bold ${status ? "" : "border-dashed"}`}
                  style={{
                    background: s?.color ?? "#ffffff",
                    color: s?.ink ?? "#0f1419",
                  }}
                >
                  {status ? modeLabel(status.mode) : "—"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </PanelBox>
  );
}

function scrapText(a: ScrapAlert): string {
  return `SCRAP ALTO: ${Math.round(a.rate * 100)} % del turno (${formatQty(a.scrap)} de ${formatQty(a.total)} disparos)`;
}

function PanelBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="shrink-0 rounded border-2 border-ink bg-panel p-2">
      <h2 className="mb-1 truncate text-sm font-black">{title}</h2>
      {children}
    </section>
  );
}

/** Staff given by the plant (2026-10-21). Forklift fleet is still a MOCK figure. Map counts
 * come from the plan. */
const PLANT_PEOPLE = 311;
const PLANT_FORKLIFTS = 5;

/**
 * Plant shots and scrap of the day, as the die cast screen totals them: calendar day from 00:00
 * (the same "hoy" as Producción; the official day definition is still pending), every machine
 * Symphony reports, including those not drawn on the map (e.g. DCM 47). Scrap is Symphony's own
 * classification, not yet confirmed as rejected pieces.
 */
/** Finished goods warehouse in one line: boxes, WIP / FG and occupancy. */
function WarehouseTotals({ racks, boxes }: { racks: Rack[]; boxes: WarehouseBox[] }) {
  const all = racks.map((r) => summarize(r, boxes));
  const sum = (k: "total" | "fg" | "wip" | "capacity") => all.reduce((a, s) => a + s[k], 0);
  const [total, capacity] = [sum("total"), sum("capacity")];
  const pct = capacity ? Math.round((total / capacity) * 100) : 0;
  // AD 24 = material waiting for a place; and boxes captured where their kind does not belong
  const pending = boxes.filter((b) => zoneOf(b.rack, b.side)?.id === "AREA24_PENDIENTE").length;
  const wrong = boxes.filter((b) => misplaced(b)).length;
  return (
    <section
      className="shrink-0 rounded border-2 border-ink bg-panel px-2 py-1"
      title={`Captura manual en /almacen (base de IRL, no Atlas). Ocupación de los racks A–M: ${pct} % de ${formatQty(capacity)} cajas (las áreas AD aún no tienen capacidad). Por ubicar = cajas en AD 24. Fuera de zona = FG en racks WIP o WIP en zonas FG (solo aviso). Clic en un rack o área del mapa para ver qué tiene.`}
    >
      {/* one size and one style for everything (the plant found mixed sizes hard to read) */}
      <p className="flex flex-wrap justify-between gap-x-3 text-sm tabular-nums">
        {(
          [
            // short, so the line stays one row (one screen): the detail is in the tooltip
            ["ALMACÉN", `${formatQty(total)} · ${pct} %`],
            ["WIP", formatQty(sum("wip"))],
            ["FG", formatQty(sum("fg"))],
            ["POR UBICAR", formatQty(pending)],
            // plain text: the ⚠ glyph makes the row taller and the panel would spill over
            ...(wrong ? ([["FUERA ZONA", formatQty(wrong)]] as const) : []),
          ] as const
        ).map(([label, value]) => (
          <span key={label}>
            <b>{label}</b> {value}
          </span>
        ))}
      </p>
    </section>
  );
}

function DayTotals({ feed }: { feed: MachineFeed }) {
  const p = production(feed);
  const rate = p.shotsToday > 0 ? Math.round((p.scrapToday / p.shotsToday) * 100) : null;
  const scope = `desde 00:00 · ${p.machineCount} máquinas en Symphony (incluye las que no están en el mapa)`;
  return (
    <div className="grid shrink-0 grid-cols-2 gap-2">
      <div className="rounded border-2 border-ink bg-panel px-2 py-1" title={`Disparos ${scope}`}>
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold text-ink-3">Tiros totales hoy</span>
          <span className="text-xl font-black tabular-nums">{formatQty(p.shotsToday)}</span>
        </p>
        <p className="truncate text-xs text-ink-3">
          desde 00:00 · ayer {formatQty(p.shotsYesterday)}
        </p>
      </div>
      <div
        className="rounded border-2 border-hold bg-hold-bg px-2 py-1"
        title={`Scrap según la clasificación de Symphony (sin validar como piezas rechazadas) · ${scope}`}
      >
        <p className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold text-ink-3">Scrap total hoy</span>
          <span className="text-xl font-black text-hold tabular-nums">
            {formatQty(p.scrapToday)}
          </span>
        </p>
        <p className="truncate text-xs text-ink-3">
          {rate === null ? "sin tiros hoy" : `${rate} % de los tiros · según Symphony`}
        </p>
      </div>
    </div>
  );
}

/** Plant facts and the map legend, compact: one line each instead of two tall boxes. */
function PlantAndLegend({ machines, zones }: { machines: number; zones: Zone[] }) {
  const facts: [string, number, boolean][] = [
    ["Personal", PLANT_PEOPLE, false],
    ["Montacargas", PLANT_FORKLIFTS, true],
    ["Máquinas", machines, false],
    ["Cuarentenas", zones.filter((z) => z.kind === "QUARANTINE").length, false],
    ["Almacenes", zones.filter((z) => z.kind === "STORAGE").length, false],
  ];
  return (
    <section className="shrink-0 rounded border-2 border-ink bg-panel p-2 text-xs">
      <p className="flex flex-wrap gap-x-3">
        <span className="font-black">Planta</span>
        {facts.map(([label, value, mock]) => (
          <span key={label}>
            <span className="text-ink-3">{label}</span>{" "}
            <b className="tabular-nums">{formatQty(value)}</b>
            {mock && <span className="text-ink-3"> sim.</span>}
          </span>
        ))}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-black">Estado (DCM)</span>
        {STATUS_CODES.map((code) => {
          const st = statusStyle(code);
          return (
            <span key={code} className="flex items-center gap-1">
              <span
                className="inline-block h-2.5 w-4 rounded-sm border border-ink"
                style={{ background: st.color }}
              />
              {st.label}
            </span>
          );
        })}
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-ink-3">
        <span>Modo: PO · M (manual) · SA (semi) · A (auto)</span>
        <span className="flex items-center gap-1">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full border border-ink"
            style={{ background: RUNNING }}
          />
          corriendo
        </span>
        <span>Punteada = sin datos</span>
      </p>
    </section>
  );
}
