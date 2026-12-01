"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { partKey, type PartRoutes } from "@/atlas/part-route";
import { routeWith } from "@/atlas/routings";
import type { PlantMap } from "@/atlas/plant";
import { ArrowRight, CircleAlert, TriangleAlert } from "lucide-react";
import { fmtWhen } from "@/planner/format";
import { machineKey, type UpcomingMoldChange } from "@/planner/upcoming";
import { formatQty, formatTime } from "@/ui/format";
import {
  Badge,
  Banner,
  EmptyState,
  LiveIndicator,
  Panel,
  StatusBadge,
  StatusLegend,
  StatusSwatch,
  segItem,
  segmented,
} from "@/ui/kit";
import { BRAND, CHART, STATUS, UI } from "@/ui/tokens";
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
import { pastHourShots, production, type Production } from "@/symphony/production";
import { operationalAlerts } from "@/alerts/alerts";
import {
  alertLine,
  alertsBySerial,
  byMachineNumber,
  mapTag,
  plantSummary,
  type MapTag,
  SEVERITY_LABEL,
  type MachineAlerts,
  type PlantSummary,
} from "@/insights/map";
import {
  scrapAlert,
  SCRAP_ALERT_MIN_SHOTS,
  SCRAP_ALERT_RATE,
  type ScrapAlert,
} from "@/symphony/scrap-alert";
import { modeLabel, statusStyle, type MachineFeed, type MachineStatus } from "@/symphony/status";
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
  /** Its operational alerts ("Atención operativa"), null when it has none. */
  alerts: MachineAlerts | null;
};

/** Mode badge fill of a running machine (the independent "running" indicator). */
const RUNNING = STATUS.running.color;

/** Red of the high scrap alert: the Fault red of the state palette. */
const ALERT = STATUS.fault.color;

/** Dark outline of the tags and badges drawn on the map, so they read on any floor. */
const MAP_INK = BRAND.dark;

/** Fill and frame of the warehouse racks' occupancy bars (light Argos blue, reads on the floor). */
const RACK = CHART.expected;

/**
 * Freshness of the live strip. The map has no staleness rule of its own, so this one is technical:
 * the data counts as fresh while the last refresh reached the browser less than 3 refresh
 * intervals ago (45 s). Measured on the browser's clock from when each new reading arrived, so a
 * clock difference with the server never marks it stale. No Symphony answer = never fresh.
 */
const STALE_MS = REFRESH_MS * 3;
/** How often the strip checks the age of the last reading. */
const STALE_CHECK_MS = 5_000;

export function PlantMapView({
  data,
  machineStatus,
  scrapCauses,
  routes,
  plan,
  boxes,
  timeZone,
  moldChanges,
}: {
  data: PlantMap;
  /** Next mold change per machine from the Planeador's program; null = program or Symphony
   * unreachable. */
  moldChanges: UpcomingMoldChange[] | null;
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
  // Which list the machines box shows (2026-12-01, plant request): "Corriendo ahora" first.
  const [machinesTab, setMachinesTab] = useState<MachinesTab>("corriendo");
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
  // Computed once per refresh and shared by every view of it (attention panel, matrix, map tags,
  // running list, summary), so they never disagree.
  const prod = useMemo(() => (machineStatus ? production(machineStatus) : null), [machineStatus]);
  const attention = useMemo(
    () => operationalAlerts(machineStatus, Date.parse(data.generatedAt)),
    [machineStatus, data.generatedAt],
  );
  const alertsOf = useMemo(() => alertsBySerial(attention), [attention]);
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
      alerts: (status && alertsOf.get(status.ser)) || null,
    };
  });
  const slotOf = (ser: string) => named.find((m) => m.status?.ser === ser)?.slot.id;
  const summary = plantSummary(prod, named.map((m) => m.status?.ser ?? null));
  // a planner machine name ("DCM 7") → its slot on the map
  const slotOfName = (name: string) =>
    named.find((m) => machineKey(m.name) === machineKey(name))?.slot.id;
  const toggleMark = (slot: string) => setMarkedSlot((cur) => (cur === slot ? null : slot));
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
      className={`grid h-[calc(100dvh-4.5rem)] min-h-[32rem] gap-2 ${
        // the map dominates (~70 %); the operations panel takes ~30 % within readable bounds
        open
          ? "grid-cols-[minmax(0,1fr)_32rem_24rem]"
          : "grid-cols-[minmax(0,1fr)_clamp(24rem,32%,40rem)]"
      }`}
    >
      <div
        className="relative min-h-0 overflow-hidden rounded-card border border-line bg-map-backdrop shadow-card"
        style={{
          // subtle grid wherever the SVG leaves the backdrop visible (white at 4 %)
          backgroundImage:
            "linear-gradient(rgb(255 255 255 / 0.04) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.04) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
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
              <rect width={25.6} height={27.3} fill={UI.mapBackdrop} />
              <path
                d="M0 0.6H25.6M0.6 0V27.3"
                stroke={BRAND.white}
                strokeOpacity={0.04}
                strokeWidth={1.2}
              />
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
                fill={BRAND.white}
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
        <LiveStrip
          connected={machineStatus !== null}
          readAt={data.generatedAt}
          planSavedAt={plan?.layout.savedAt ?? null}
          timeZone={timeZone}
        />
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
            slotOf={slotOf}
            onOpen={openMachine}
          />
        </>
      ) : (
        <aside className="@container/side flex min-h-0 flex-col gap-1 overflow-x-hidden relative overflow-y-auto">
          {/* Wide panel (the map is bounded by height, so it loses no size): lists in several
              columns, so everything fits on one screen. Every box keeps its full height
              (shrink-0): content never spills out of its frame; on a short screen the panel
              scrolls on its own instead of cutting the last boxes. The Atlas load counters (en piso,
              HOLD, pre-almacén, almacén) were removed on 2026-10-30: Atlas has no real loads yet;
              "Atención operativa" takes their place. Order (2026-12-01): what needs attention, the
              plant in three figures, what runs, where each machine is, where the material goes,
              the warehouse, and the legend last. */}
          <AttentionPanel
            summary={attention}
            causes={scrapCauses}
            slotOf={slotOf}
            marked={markedSlot}
            onMark={toggleMark}
          />
          <PlantSummaryCard summary={summary} drawn={named.length} />
          {/* one box, two views (plant request 2026-12-01): what runs (default) or every machine;
              the room it frees holds the upcoming mold changes */}
          {machinesTab === "corriendo" && prod ? (
            <RunningNow
              prod={prod}
              machines={named}
              routes={routes}
              onOpen={openMachine}
              tabs={
                <MachinesTabs
                  tab={machinesTab}
                  onTab={setMachinesTab}
                  running={prod.running.length}
                  machines={named.length}
                />
              }
            />
          ) : (
            <MachineList
              machines={named}
              offline={machineStatus === null}
              timeZone={timeZone}
              marked={markedSlot}
              onMark={toggleMark}
              tabs={
                <MachinesTabs
                  tab="maquinas"
                  onTab={setMachinesTab}
                  running={prod?.running.length ?? null}
                  machines={named.length}
                />
              }
            />
          )}
          <MoldChangesPanel changes={moldChanges} slotOf={slotOfName} onMark={toggleMark} />
          {prod && <DepartmentLoadPanel running={prod.running} routes={routes} />}
          {racks.length > 0 && <WarehouseTotals racks={racks} boxes={boxes} />}
          <PlantAndLegend
            machines={named.length}
            zones={plan ? (geometry?.zones ?? []) : RENDER_GEOMETRY.zones}
          />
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
      ? { bg: s.color, color: s.ink, border: MAP_INK }
      : // no data (offline or not reported by the DCM screen): the "Sin datos" gray, never Offline
        {
          bg: STATUS.noData.color,
          color: offline ? UI.textSecondary : STATUS.noData.ink,
          border: MAP_INK,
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
      <rect x={x0} y={y0} width={x1 - x0} height={h} fill={MAP_INK} fillOpacity={0.01} />
      <rect
        x={x0}
        y={y0}
        width={(x1 - x0) * used}
        height={h}
        fill={RACK}
        fillOpacity={0.5}
        pointerEvents="none"
      />
      {used > 0 && used < 1 && (
        // edge of the fill, so the level reads at a glance
        <line
          x1={x0 + (x1 - x0) * used}
          y1={y0}
          x2={x0 + (x1 - x0) * used}
          y2={y1}
          stroke={BRAND.white}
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
        stroke={selected ? BRAND.white : RACK}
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
        fontWeight={800}
        fill={BRAND.white}
        stroke={MAP_INK}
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
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill={MAP_INK} fillOpacity={0.01} />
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
            stroke={BRAND.white}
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
          fontWeight={800}
          fill={wrong ? STATUS.process.color : BRAND.white}
          stroke={MAP_INK}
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
  const { slot, box, name, status, scrap, alerts } = machine;
  const tag = alerts ? mapTag(alerts.alerts) : null;
  const x = box.x0;
  const y = box.y0;
  const cell = { w: box.x1 - box.x0, h: box.y1 - box.y0 };
  const s = status ? statusStyle(status.status) : null;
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
          ? `${title}${scrap ? ` · ${scrapText(scrap)}` : ""}${
              alerts ? ` · ${alerts.alerts.map(alertLine).join(" · ")}` : ""
            } · clic para ver detalle`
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
            // no data: the "Sin datos" gray with a dashed border, never the Offline color
            fill={s?.color ?? STATUS.noData.color}
            stroke={MAP_INK}
            strokeWidth={1.5}
            strokeDasharray={status ? undefined : "5 3"}
          />
          <text
            x={slot.x}
            y={slot.y + 40}
            textAnchor="middle"
            fontSize={15}
            fontWeight={700}
            fill={s?.ink ?? (offline ? UI.textSecondary : STATUS.noData.ink)}
          >
            {name}
          </text>
        </>
      )}
      {scrap && (
        <g pointerEvents="none">
          {/* the cell's frame carries the alert (operational meaning: kept strong) */}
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
            stroke={BRAND.white}
            strokeWidth={1.5}
          />
          <text
            x={x + 40}
            y={y + 14}
            textAnchor="middle"
            fontSize={13}
            fontWeight={700}
            fill={STATUS.fault.ink}
          >
            SCRAP {Math.round(scrap.rate * 100)}%
          </text>
        </g>
      )}
      {tag && (
        // stop / lost communication: its own tag, stacked under the scrap tag when both apply
        <AlertTag tag={tag} x={x - 2} y={scrap ? y + 21 : y - 2} maxWidth={cell.w - 30} />
      )}
      {status && (
        <g transform={`translate(${x + cell.w - 14} ${y + 14})`}>
          {/* green = running, so the running machines stand out at a glance */}
          <circle
            r={14}
            fill={machine.running ? RUNNING : BRAND.white}
            stroke={MAP_INK}
            strokeWidth={1.5}
          />
          <text
            y={5}
            textAnchor="middle"
            fontSize={12}
            fontWeight={700}
            fill={machine.running ? STATUS.running.ink : UI.text}
          >
            {modeLabel(status.mode)}
          </text>
        </g>
      )}
    </g>
  );
}

/** Tag of a stop / lost-communication alert on the map: fill by severity, as the state palette. */
const TAG_LOOK = {
  critical: STATUS.fault,
  warning: STATUS.process,
} as const;

/** Font size of the alert tags (the SCRAP tag's family: 13 there, the texts here are longer). */
const TAG_FONT = 12;

/**
 * A stop or lost-communication alert as a small tag in the cell's top-left corner (map units, so
 * it scales with the zoom). Never wider than `maxWidth` (the space left of the mode badge): a
 * longer text is condensed to fit instead of covering the badge.
 */
function AlertTag({
  tag,
  x,
  y,
  maxWidth,
}: {
  tag: MapTag;
  x: number;
  y: number;
  maxWidth: number;
}) {
  const look = TAG_LOOK[tag.severity];
  const pad = 5;
  // average width of Inter bold caps and digits ≈ 0.62 em: an estimate, enough to size the box
  const natural = tag.text.length * TAG_FONT * 0.62;
  const width = Math.min(natural + pad * 2, Math.max(maxWidth, 40));
  const fit = natural + pad * 2 > width;
  return (
    <g pointerEvents="none">
      <rect
        x={x}
        y={y}
        width={width}
        height={20}
        rx={4}
        fill={look.color}
        stroke={BRAND.white}
        strokeWidth={1.5}
      />
      <text
        x={x + pad}
        y={y + 14}
        fontSize={TAG_FONT}
        fontWeight={700}
        fill={look.ink}
        {...(fit && { textLength: width - pad * 2, lengthAdjust: "spacingAndGlyphs" })}
      >
        {tag.text}
      </text>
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
      <rect {...box} stroke={MAP_INK} strokeWidth={12} />
      <rect {...box} stroke={BRAND.white} strokeWidth={6} />
      <rect {...box} stroke={BRAND.white} strokeWidth={4}>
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
 * State of the data at the bottom of the map: live or stale (see STALE_MS), last reading, refresh
 * rate, sources, and what is simulated. Green only when the reading is recent and Symphony answered.
 */
function LiveStrip({
  connected,
  readAt,
  planSavedAt,
  timeZone,
}: {
  /** Symphony (the DCM screen) answered. */
  connected: boolean;
  /** When the server read the data (each refresh brings a new one). */
  readAt: string;
  planSavedAt: string | null;
  timeZone: string;
}) {
  const stale = useStale(readAt);
  const fresh = connected && !stale;
  return (
    <div className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2 gap-y-0.5 rounded-control border border-line bg-panel/95 px-2 py-1 text-xs text-ink-3 shadow-float">
      <LiveIndicator fresh={fresh}>
        <span className={`font-semibold ${fresh ? "text-ok" : "text-warn"}`}>
          {!connected ? "Sin conexión" : stale ? "Desactualizado" : "En vivo"}
        </span>
      </LiveIndicator>
      <span aria-hidden>·</span>
      <span
        className="tabular"
        title={`Datos leídos por el servidor; se consideran desactualizados si no llega una lectura nueva en ${STALE_MS / 1000} s (3 actualizaciones).`}
      >
        Última lectura <b className="font-semibold text-ink">{formatClock(readAt, timeZone)}</b> ·
        cada {REFRESH_MS / 1000} s
      </span>
      <span aria-hidden>·</span>
      <span>
        {connected
          ? "Estado de máquinas: pantalla DCM (Symphony)"
          : "Sin conexión con la pantalla de máquinas (DCM): estado no disponible"}
        {planSavedAt ? ` · Plano oficial del ${formatTime(planSavedAt, timeZone)}` : ""}
      </span>
      <Badge
        tone="neutral"
        title="Montacargas y personas del mapa son una simulación, no datos reales"
      >
        Montacargas y personas = simulación
      </Badge>
    </div>
  );
}

/**
 * True when no new reading has arrived for STALE_MS. `stamp` changes with every refresh; the age is
 * counted on the browser's clock from the moment each new stamp is seen.
 */
function useStale(stamp: string): boolean {
  const [seen, setSeen] = useState({ stamp, stale: false });
  // a new reading arrived: fresh again
  if (seen.stamp !== stamp) setSeen({ stamp, stale: false });
  useEffect(() => {
    const arrived = Date.now();
    const t = setInterval(() => {
      const stale = Date.now() - arrived > STALE_MS;
      setSeen((cur) => (cur.stamp === stamp && cur.stale !== stale ? { stamp, stale } : cur));
    }, STALE_CHECK_MS);
    return () => clearInterval(t);
  }, [stamp]);
  return seen.stamp === stamp && seen.stale;
}

/** HH:MM:SS in the plant's time zone (the strip refreshes every 15 s: minutes alone hide it). */
function formatClock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** Green dot of a machine with shots in the past hour (with an accessible name, never color alone). */
function RunningDot({ small }: { small?: boolean }) {
  return (
    <span
      role="img"
      aria-label="corriendo"
      title="Corriendo: disparos en la última hora"
      className={`inline-block shrink-0 rounded-full bg-status-running ${small ? "h-1.5 w-1.5" : "h-2 w-2"}`}
    />
  );
}

/**
 * Machines running right now and the part number each one runs. "Running" = at least one shot in
 * the past hour, the same rule as Producción ("Máquinas corriendo"). Click opens the machine and
 * its route in Atlas. Every running machine is listed (none hidden); high scrap has its own icon,
 * and a part without an Atlas route is gray and says so to screen readers.
 */
function RunningNow({
  prod,
  machines,
  routes,
  onOpen,
  tabs,
}: {
  /** The box's tab bar (title row). */
  tabs: ReactNode;
  /** production() of the current feed. */
  prod: Production;
  machines: NamedMachine[];
  routes: PartRoutes;
  onOpen: (slot: string) => void;
}) {
  const { running, machineCount } = prod;
  const rows = running
    .map(({ machine }) => {
      const named = machines.find((m) => m.status?.ser === machine.ser);
      return { machine, slot: named?.slot, scrap: named?.scrap ?? null };
    })
    .sort((a, b) => byMachineNumber(a.machine.name, b.machine.name));
  const scrapRule = `scrap ≥ ${Math.round(SCRAP_ALERT_RATE * 100)} % del turno actual, evaluado desde ${SCRAP_ALERT_MIN_SHOTS} disparos`;
  return (
    <Panel
      dense
      className="shrink-0"
      title={tabs}
      actions={
        <span className="tabular text-xs text-ink-3">
          de {machineCount} en Symphony<span className="hidden @[30rem]/side:inline"> · número de parte</span>
        </span>
      }
      bodyClassName="@container px-3 pb-1.5"
    >
      {rows.length === 0 ? (
        <EmptyState>Ninguna máquina con disparos en la última hora.</EmptyState>
      ) : (
        // more columns when the panel is wide or many machines run (the most seen in a day is 24),
        // so nothing is pushed off
        <ul
          className={`grid grid-cols-2 gap-x-2 gap-y-px text-xs @[26rem]:grid-cols-3 ${
            rows.length > 18 ? "@[34rem]:grid-cols-4" : ""
          }`}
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
                    inAtlas ? "con ruta en ATLAS" : "sin ruta en ATLAS"
                  }${scrap ? ` · ${scrapText(scrap)}` : ""}${slot ? " · clic para ver detalle y ruta" : ""}`}
                  className="grid w-full grid-cols-[auto_3.25rem_11px_minmax(0,1fr)] items-center gap-1 rounded-badge px-1 text-left transition-colors duration-150 enabled:hover:bg-hover"
                >
                  <RunningDot />
                  <span className="font-bold whitespace-nowrap text-ink">{machine.name}</span>
                  {/* fixed slot, so the part numbers stay aligned with or without the icon */}
                  {scrap ? (
                    <CircleAlert size={11} role="img" aria-label="scrap alto" className="text-hold" />
                  ) : (
                    <span aria-hidden />
                  )}
                  <span
                    className={`truncate font-mono text-[11.5px] ${inAtlas ? "text-ink" : "text-ink-3"}`}
                  >
                    {pn ?? "—"}
                    {!inAtlas && <span className="sr-only"> (sin ruta en ATLAS)</span>}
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
          className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-ink-3"
          title={`Número de parte gris = sin ruta en ATLAS (su carga no cuenta por departamento) · Ícono rojo = ${scrapRule}`}
        >
          <span className="truncate">
            Gris = parte sin ruta en ATLAS ·{" "}
            <CircleAlert size={11} aria-hidden className="inline align-[-1px] text-hold" />{" "}
            <span className="font-semibold text-hold">scrap alto</span> (≥{" "}
            {Math.round(SCRAP_ALERT_RATE * 100)} % del turno)
          </span>
        </p>
      )}
    </Panel>
  );
}

/** Icon and ink of a machine's most severe alert in the matrix (same words as the attention panel). */
const ALERT_ICON = {
  critical: { icon: CircleAlert, ink: "text-hold" },
  warning: { icon: TriangleAlert, ink: "text-warn" },
} as const;

function MachineList({
  machines,
  offline,
  timeZone,
  marked,
  onMark,
  tabs,
}: {
  /** The box's tab bar (title row). */
  tabs: ReactNode;
  machines: NamedMachine[];
  offline: boolean;
  timeZone: string;
  /** Slot currently marked on the map. */
  marked: string | null;
  onMark: (slot: string) => void;
}) {
  // Sorted by DCM number so a machine is easy to find. Every cell has the same grammar, in fixed
  // slots so the columns stay aligned: name (ink) · alert icon (most severe operational alert) ·
  // running dot · state chip with the mode. Full status in the tooltip.
  const sorted = [...machines].sort((a, b) => byMachineNumber(a.name, b.name));
  return (
    <Panel
      dense
      className="shrink-0"
      title={tabs}
      actions={
        <span className="text-xs text-ink-3">
          {machines.length} en el mapa · clic para señalar
        </span>
      }
      bodyClassName="@container px-3 pb-1.5"
    >
      {offline && (
        <Banner tone="critical" compact className="mb-1">
          Sin conexión con la pantalla DCM.
        </Banner>
      )}
      <ul className="grid grid-cols-3 gap-x-0.5 gap-y-px text-xs @[27rem]:grid-cols-4 @[34rem]:grid-cols-5">
        {sorted.map(({ slot, name, status, scrap, running, alerts }) => {
          const s = status ? statusStyle(status.status) : null;
          const isMarked = marked === slot.id;
          const look = alerts ? ALERT_ICON[alerts.severity] : null;
          const detail = status
            ? `${s?.label} · modo ${modeLabel(status.mode)} · ${running ? "corriendo (disparos en la última hora)" : "sin disparos en la última hora"} · ${status.cycleTime.toFixed(1)} s · ${Math.round(status.perf * 100)}%${
                status.lastShot ? ` · último disparo ${formatTime(status.lastShot, timeZone)}` : ""
              }${scrap ? ` · ${scrapText(scrap)}` : ""}${
                alerts ? `\n${alerts.alerts.map(alertLine).join("\n")}` : "\nSin alertas"
              }`
            : "no aparece en la pantalla DCM";
          return (
            <li key={slot.id}>
              <button
                type="button"
                aria-pressed={isMarked}
                title={`${name}: ${detail}\n${isMarked ? "Quitar marca del mapa" : "Señalar en el mapa"}`}
                onClick={() => onMark(slot.id)}
                className={`grid w-full grid-cols-[minmax(0,1fr)_11px_6px_1.625rem] items-center gap-0.5 rounded-badge px-0.5 py-px text-left transition-colors duration-150 ${
                  isMarked ? "bg-selected ring-1 ring-accent ring-inset" : "hover:bg-hover"
                }`}
              >
                <span className="truncate font-semibold whitespace-nowrap text-ink">{name}</span>
                {alerts && look ? (
                  <look.icon
                    size={11}
                    role="img"
                    aria-label={`alerta ${SEVERITY_LABEL[alerts.severity].toLowerCase()}`}
                    className={look.ink}
                  />
                ) : (
                  <span aria-hidden />
                )}
                {running ? <RunningDot small /> : <span aria-hidden />}
                {/* the state is the chip's color: said in words too, never color alone */}
                <span className="sr-only">{s ? s.label : "sin datos"}</span>
                {s && status ? (
                  <StatusBadge
                    color={s.color}
                    ink={s.ink}
                    title={`${s.label} · modo ${modeLabel(status.mode)}`}
                    className="w-full px-0! leading-4"
                  >
                    {modeLabel(status.mode)}
                  </StatusBadge>
                ) : (
                  <StatusBadge
                    color={STATUS.noData.color}
                    ink={STATUS.noData.ink}
                    className="w-full px-0! leading-4 outline-1 -outline-offset-1 outline-ink-3 outline-dashed"
                    title="Sin datos"
                  >
                    —
                  </StatusBadge>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function scrapText(a: ScrapAlert): string {
  return `SCRAP ALTO: ${Math.round(a.rate * 100)} % del turno (${formatQty(a.scrap)} de ${formatQty(a.total)} disparos)`;
}

/** Staff given by the plant (2026-10-21). Forklift fleet is still a MOCK figure. Map counts
 * come from the plan. */
const PLANT_PEOPLE = 311;
const PLANT_FORKLIFTS = 5;

/** Finished goods warehouse in one line: boxes, occupancy, WIP / FG, pending and misplaced. */
function WarehouseTotals({ racks, boxes }: { racks: Rack[]; boxes: WarehouseBox[] }) {
  const all = racks.map((r) => summarize(r, boxes));
  const sum = (k: "total" | "fg" | "wip" | "capacity") => all.reduce((a, s) => a + s[k], 0);
  const [total, capacity] = [sum("total"), sum("capacity")];
  // no capacity recorded → no occupancy (never 0 %)
  const pct = capacity ? `${Math.round((total / capacity) * 100)} %` : "—";
  // AD 24 = material waiting for a place; and boxes captured where their kind does not belong
  const pending = boxes.filter((b) => zoneOf(b.rack, b.side)?.id === "AREA24_PENDIENTE").length;
  const wrong = boxes.filter((b) => misplaced(b)).length;
  return (
    <section
      aria-label="Almacén"
      className="shrink-0 rounded-card border border-line bg-panel px-3 py-1.5 shadow-card"
      title={`Captura manual en /almacen (base de Argos, no Atlas). Ocupación de los racks A–M: ${pct} de ${formatQty(capacity)} cajas (las áreas AD aún no tienen capacidad). Por ubicar = cajas en AD 24. Fuera de zona = FG en racks WIP o WIP en zonas FG (solo aviso). Clic en un rack o área del mapa para ver qué tiene.`}
    >
      {/* small labels, emphasized values, one row (one screen): the detail is in the tooltip */}
      <dl className="flex flex-wrap items-baseline justify-between gap-x-3">
        {(
          [
            ["Almacén", `${formatQty(total)} cajas`, false],
            ["Ocupación racks A–M", pct, false],
            ["WIP", formatQty(sum("wip")), false],
            ["FG", formatQty(sum("fg")), false],
            ["Por ubicar", formatQty(pending), false],
            ...(wrong ? ([["Fuera de zona", formatQty(wrong), true]] as const) : []),
          ] as const
        ).map(([label, value, warn]) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="text-[11px] font-medium text-ink-3">{label}</dt>
            <dd className={`tabular text-sm font-semibold ${warn ? "text-warn" : "text-ink"}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * "Resumen de planta": the plant in three figures, each with its period and its universe.
 * Running = machines with shots in the past hour, out of the machines Symphony reports (that set
 * is not the map's: Symphony reports some machines not drawn, e.g. DCM 47, and the map draws some
 * Symphony does not report). Shots and scrap as the die cast screen totals them: calendar day from
 * 00:00 (the same "hoy" as Producción; the official day definition is still pending), every
 * machine Symphony reports. Scrap is Symphony's own classification, not yet confirmed as rejected
 * pieces. Without Symphony it says so instead of showing zeros.
 */
function PlantSummaryCard({ summary: p, drawn }: { summary: PlantSummary | null; drawn: number }) {
  if (!p)
    return (
      <section
        aria-label="Resumen de planta"
        className="shrink-0 rounded-card border border-line bg-panel px-3 py-1.5 shadow-card"
      >
        <h2 className="text-sm font-semibold text-ink">Resumen de planta</h2>
        <p className="text-xs text-ink-3">
          <b className="font-semibold text-ink">Sin datos de Symphony:</b> máquinas corriendo,
          disparos y scrap de hoy no disponibles. El mapa dibuja {drawn} máquinas.
        </p>
      </section>
    );
  const scope = `desde 00:00 · ${p.symphony} máquinas en Symphony (incluye las que no están en el mapa)`;
  const offMap = p.offMap.length
    ? ` En Symphony pero no en el mapa: ${p.offMap.join(", ")}.`
    : "";
  const universes = `Corriendo = con al menos un disparo en la última hora, de las ${p.symphony} máquinas que reporta Symphony. El mapa dibuja ${p.drawn} máquinas; Symphony reporta ${p.drawnWithData} de ellas.${offMap}`;
  return (
    <section
      aria-label="Resumen de planta"
      className="shrink-0 rounded-card border border-line bg-panel px-3 pt-1 pb-1.5 shadow-card"
    >
      <h2 className="text-sm font-semibold text-ink">Resumen de planta</h2>
      <dl className="grid grid-cols-3 divide-x divide-line">
        <SummaryFigure
          label="Corriendo ahora"
          value={
            <>
              {p.running}
              <span className="font-semibold text-ink-3"> / {p.symphony}</span>
            </>
          }
          detail={`con disparos en la última hora · de ${p.symphony} en Symphony`}
          title={universes}
        />
        <SummaryFigure
          label="Disparos hoy"
          value={formatQty(p.shotsToday)}
          detail={`desde 00:00 · ayer ${formatQty(p.shotsYesterday)}`}
          title={`Disparos ${scope} · disparos, no piezas`}
        />
        <SummaryFigure
          label="Scrap hoy"
          // red only on a figure: "—" (no shots today) is missing data, not scrap
          critical={p.scrapShare !== null}
          value={p.scrapShare === null ? "—" : `${Math.round(p.scrapShare * 100)} %`}
          detail={
            p.scrapShare === null
              ? "sin disparos hoy"
              : `${formatQty(p.scrapToday)} disparos · desde 00:00`
          }
          title={`Scrap según la clasificación de Symphony (sin validar como piezas rechazadas) · ${formatQty(p.scrapToday)} de ${formatQty(p.shotsToday)} disparos · ${scope}`}
        />
      </dl>
      {/* the two universes and what the scrap is, said once for the three figures */}
      <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] leading-snug text-ink-3">
        <span title={universes}>
          Mapa: <b className="tabular font-semibold text-ink">{p.drawn}</b> máquinas,{" "}
          {p.drawnWithData} en Symphony
        </span>
        <span>Scrap según Symphony, sin validar como piezas rechazadas</span>
      </p>
    </section>
  );
}

/** One figure of the plant summary: label (11px), value (22px, tabular), context (11px). */
function SummaryFigure({
  label,
  value,
  detail,
  title,
  critical,
}: {
  label: string;
  value: ReactNode;
  detail: string;
  title: string;
  /** Scrap: the red ink it has on every screen. */
  critical?: boolean;
}) {
  return (
    <div title={title} className="flex min-w-0 flex-col px-2 first:pl-0 last:pr-0">
      <dt className="truncate text-[11px] font-medium text-ink-3">{label}</dt>
      <dd
        className={`tabular truncate text-[22px] leading-tight font-bold ${critical ? "text-hold" : "text-ink"}`}
      >
        {value}
      </dd>
      <dd className="line-clamp-3 text-[11px] leading-snug text-ink-3">{detail}</dd>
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
    <section
      aria-label="Planta y leyenda"
      className="shrink-0 rounded-card border border-line bg-panel px-3 py-1.5 text-xs shadow-card"
    >
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-semibold text-ink">Planta</span>
        {facts.map(([label, value, mock]) => (
          <span key={label}>
            <span className="text-ink-3">{label}</span>{" "}
            <b className="tabular font-semibold text-ink">{formatQty(value)}</b>
            {mock && (
              <span className="text-ink-3" title="Dato simulado, no real">
                {" "}
                sim.
              </span>
            )}
          </span>
        ))}
      </p>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-semibold text-ink">Estado (DCM)</span>
        <StatusLegend
          extra={
            <>
              <StatusSwatch color={STATUS.noData.color} label="Sin datos" />
              <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-status-running" />
                corriendo
              </span>
            </>
          }
        />
        <span className="text-ink-3">Modo: PO · M (manual) · SA (semi) · A (auto)</span>
      </div>
    </section>
  );
}

type MachinesTab = "corriendo" | "maquinas";

/** Tab bar of the machines box: "Corriendo ahora" (default) and "Máquinas", with their counts. */
function MachinesTabs({
  tab,
  onTab,
  running,
  machines,
}: {
  tab: MachinesTab;
  onTab: (t: MachinesTab) => void;
  /** null = Symphony did not answer: there is no running list to show. */
  running: number | null;
  machines: number;
}) {
  const item = (t: MachinesTab, label: string, n: number | null, disabled = false) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      disabled={disabled}
      onClick={() => onTab(t)}
      className={`${segItem(tab === t)} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50`}
      title={disabled ? "Sin datos de Symphony" : undefined}
    >
      {label}
      {n !== null && <span className="tabular ml-1 font-normal text-ink-3">{n}</span>}
    </button>
  );
  return (
    <div role="tablist" aria-label="Máquinas" className={segmented}>
      {item("corriendo", "Corriendo ahora", running, running === null)}
      {item("maquinas", "Máquinas", machines)}
    </div>
  );
}

/**
 * Next mold change per machine, from the Planeador's program (same dates as its Gantt) against the
 * mold Symphony reports mounted now (src/planner/upcoming.ts). A plan, not a confirmed change: the
 * program can move, and a change is only seen in Symphony once the new mold is mounted.
 */
function MoldChangesPanel({
  changes,
  slotOf,
  onMark,
}: {
  changes: UpcomingMoldChange[] | null;
  slotOf: (machine: string) => string | undefined;
  onMark: (slot: string) => void;
}) {
  return (
    <Panel
      dense
      className="shrink-0"
      title="Próximos cambios de molde"
      actions={
        <span
          className="text-xs text-ink-3"
          title={
            "Primera orden pendiente de cada máquina que necesita un molde distinto al que Symphony reporta montado. Es el programa del Planeador, no un cambio confirmado.\n" +
            "Solo cambios con fecha en el programa; las órdenes sin rate no tienen fecha (ver Planeador)."
          }
        >
          {changes ? `${changes.length} · ` : ""}según el Planeador
        </span>
      }
      bodyClassName="@container px-3 pb-1.5"
    >
      {changes === null ? (
        <EmptyState>
          No se pudo leer el programa del Planeador o Symphony no respondió (molde montado
          desconocido).
        </EmptyState>
      ) : changes.length === 0 ? (
        <EmptyState>
          Ningún cambio de molde con fecha en el programa. Solo cambios con fecha; las órdenes sin
          rate no tienen fecha (ver Planeador).
        </EmptyState>
      ) : (
        <ul className="relative max-h-[min(11rem,24dvh)] overflow-y-auto text-xs">
          {changes.map((c) => {
            const slot = slotOf(c.machine);
            const when = c.overdue ? `desde ${fmtWhen(c.start)}` : fmtWhen(c.start);
            return (
              <li key={c.machine} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  disabled={!slot}
                  onClick={() => slot && onMark(slot)}
                  title={`${c.machine} · orden #${c.orderId} ${c.partNumber} · ${formatQty(c.quantity)} pz\nMolde montado (Symphony): ${c.fromDie ?? "sin dato"} → molde de la orden: ${c.toDie ?? "sin elegir"}\n${
                    c.overdue
                      ? `Programada desde ${fmtWhen(c.start)} y el molde aún no aparece montado`
                      : `Programada para ${fmtWhen(c.start)}`
                  }${slot ? "\nClic para señalar la máquina en el mapa" : ""}`}
                  className="grid w-full grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-2 rounded-badge px-1 py-0.5 text-left transition-colors duration-150 enabled:hover:bg-hover"
                >
                  <span className="font-bold whitespace-nowrap text-ink">{c.machine}</span>
                  <span className="flex min-w-0 items-center gap-1 font-mono text-[11.5px]">
                    <span className="shrink-0 text-ink-3">{c.fromDie ?? "?"}</span>
                    <ArrowRight size={11} aria-hidden className="shrink-0 text-ink-3" />
                    <span className="sr-only">a</span>
                    <span
                      className={`shrink-0 font-semibold ${c.toDie ? "text-ink" : "text-warn"}`}
                    >
                      {c.toDie ?? "sin elegir"}
                    </span>
                    {/* the part number only where there is room: the molds come first */}
                    <span className="hidden truncate font-sans text-ink-3 @[30rem]:inline">
                      · {c.partNumber}
                    </span>
                  </span>
                  <span
                    className={`tabular text-right whitespace-nowrap ${
                      c.overdue ? "font-semibold text-warn" : "text-ink"
                    }`}
                  >
                    {when}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
