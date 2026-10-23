"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { PlantMap } from "@/atlas/plant";
import { formatQty, formatTime } from "@/ui/format";
import { MACHINES, PLANT_IMAGE, type MachineSlot } from "@/plant-map/layout";
import { MACHINE_NAMES } from "@/plant-map/machine-names";
import { ZONES } from "@/plant-map/walkways";
import {
  STATUS_CODES,
  modeLabel,
  statusStyle,
  type MachineFeed,
  type MachineStatus,
} from "@/symphony/status";
import { MachineDetail } from "./machine-detail";
import { Simulation } from "./simulation";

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

type NamedMachine = { slot: MachineSlot; name: string; status: MachineStatus | null };

export function PlantMapView({
  data,
  machineStatus,
  timeZone,
}: {
  data: PlantMap;
  /** null = the monitoring service did not answer (or is not configured). */
  machineStatus: MachineFeed | null;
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
  // Slot picked in the machine list, marked on the map so it can be found (click again to clear).
  const [markedSlot, setMarkedSlot] = useState<string | null>(null);

  const named: NamedMachine[] = MACHINES.flatMap((slot) => {
    const n = MACHINE_NAMES[slot.id];
    if (!n) return [];
    return [
      {
        slot,
        name: n.name,
        status: (n.ser && machineStatus?.machines.find((m) => m.ser === n.ser)) || null,
      },
    ];
  });
  const onHold = data.loads.filter((l) => l.status === "HOLD" || l.status === "BLOCKED").length;
  const [pre, wh] = data.offFloor;
  const open = named.find((m) => m.slot.id === openSlot && m.status);
  // The open machine is framed on the map too, so the drawer and the map read together.
  const marked = open ?? named.find((m) => m.slot.id === markedSlot);

  return (
    <div
      className={`grid h-[calc(100dvh-4rem)] min-h-[32rem] gap-3 ${
        open ? "grid-cols-[1fr_34rem]" : "grid-cols-[1fr_22rem]"
      }`}
    >
      <div className="relative min-h-0 overflow-hidden rounded border-2 border-ink bg-[#383632]">
        <svg
          viewBox={`0 0 ${PLANT_IMAGE.width} ${PLANT_IMAGE.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full"
          role="img"
          aria-label="Mapa de planta con el estado de las máquinas"
        >
          <defs>
            {/* Floor of the render (measured: 25.6 × 27.3 px tiles, faint lines), repeated past its
                edges and phased to line up with the render's own grid. */}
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
          <rect {...FLOOR_BOUNDS} fill="url(#floor)" />
          <image
            href={PLANT_IMAGE.src}
            width={PLANT_IMAGE.width}
            height={PLANT_IMAGE.height}
            mask="url(#edge-fade)"
          />
          {named.map((m) => (
            <MachineOverlay
              key={m.slot.id}
              machine={m}
              offline={machineStatus === null}
              onOpen={() => setOpenSlot(m.slot.id)}
            />
          ))}
          <Simulation />
          {marked && <MachineMarker slot={marked.slot} />}
        </svg>
        <p className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-1 text-xs font-semibold text-ink">
          {machineStatus === null
            ? "Sin conexión con la pantalla de máquinas (DCM): estado no disponible."
            : "Estado de máquinas: pantalla DCM, en vivo."}{" "}
          Montacargas y personas = simulación.
        </p>
      </div>

      {/* Machine detail opens as a drawer in the panel's place: the map shrinks, never covered. */}
      {open?.status && machineStatus ? (
        <MachineDetail
          name={open.name}
          status={open.status}
          hour={machineStatus.hour}
          timeZone={timeZone}
          onClose={close}
        />
      ) : (
        <aside className="flex min-h-0 flex-col gap-3 overflow-hidden">
          <div className="grid grid-cols-2 gap-2">
            <Stat
              label="En piso"
              value={data.loads.length}
              sub={`${formatQty(data.loads.reduce((a, l) => a + l.quantity, 0))} pzs`}
            />
            <Stat label="HOLD / bloqueadas" value={onHold} tone={onHold ? "hold" : undefined} />
            <Stat label="Pre-almacén" value={pre.loads} sub={`${formatQty(pre.pieces)} pzs`} />
            <Stat label="Almacén" value={wh.loads} sub={`${formatQty(wh.pieces)} pzs`} />
          </div>
          <PlantFacts />
          <MachineList
            machines={named}
            offline={machineStatus === null}
            timeZone={timeZone}
            marked={markedSlot}
            onMark={(slot) => setMarkedSlot((cur) => (cur === slot ? null : slot))}
          />
          <Legend />
          <p className="mt-auto text-xs text-ink-3">
            Actualizado {formatTime(data.generatedAt, timeZone)} · se actualiza cada 15 s
          </p>
        </aside>
      )}
    </div>
  );
}

/** Named machine: name tag in its status color and mode badge (like the DCM screen). */
function MachineOverlay({
  machine,
  offline,
  onOpen,
}: {
  machine: NamedMachine;
  offline: boolean;
  onOpen: () => void;
}) {
  const { slot, name, status } = machine;
  const x = slot.x - CELL.w / 2;
  const y = slot.y - CELL.h / 2;
  const s = status ? statusStyle(status.status) : null;
  const color = s?.color ?? "#9aa4ae";
  const title =
    status && s
      ? `${name}: ${s.label} · modo ${modeLabel(status.mode)} · ciclo ${status.cycleTime.toFixed(1)} s · perf. ${Math.round(status.perf * 100)}%${status.partName ? ` · ${status.partName}` : ""}`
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
      <title>{status ? `${title} · clic para ver detalle` : title}</title>
      {/* invisible click target: the whole machine */}
      <rect x={x} y={y} width={CELL.w} height={CELL.h} fill="transparent" />
      {/* name tag over the render's "M" */}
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
      {status && (
        <g transform={`translate(${x + CELL.w - 14} ${y + 14})`}>
          <circle r={14} fill="#ffffff" stroke="#0f1419" strokeWidth={2} />
          <text y={5} textAnchor="middle" fontSize={12} fontWeight={900} fill="#0f1419">
            {modeLabel(status.mode)}
          </text>
        </g>
      )}
    </g>
  );
}

/** Marks the machine picked in the list: pulsing ring around its cell, drawn above everything. */
function MachineMarker({ slot }: { slot: MachineSlot }) {
  const pad = 10;
  const box = {
    x: slot.x - CELL.w / 2 - pad,
    y: slot.y - CELL.h / 2 - pad,
    width: CELL.w + pad * 2,
    height: CELL.h + pad * 2,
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
  // Sorted by DCM number so a machine is easy to find; three columns of compact chips (status
  // color + mode, like the map labels) so all 36 fit without scroll. Full status in the tooltip.
  const sorted = [...machines].sort(
    (a, b) => Number(/\d+/.exec(a.name)?.[0]) - Number(/\d+/.exec(b.name)?.[0]),
  );
  return (
    <PanelBox title={`Máquinas (${machines.length}) · clic para señalar en el mapa`}>
      {offline && (
        <p className="mb-1 text-xs font-bold text-hold">Sin conexión con la pantalla DCM.</p>
      )}
      <ul className="grid grid-cols-3 gap-x-1 gap-y-px text-xs">
        {sorted.map(({ slot, name, status }) => {
          const s = status ? statusStyle(status.status) : null;
          const isMarked = marked === slot.id;
          const detail = status
            ? `${s?.label} · modo ${modeLabel(status.mode)} · ${status.cycleTime.toFixed(1)} s · ${Math.round(status.perf * 100)}%${
                status.lastShot ? ` · último disparo ${formatTime(status.lastShot, timeZone)}` : ""
              }`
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
                <span className="font-black">{name}</span>
                <span
                  className={`rounded border border-ink text-center font-bold ${status ? "" : "border-dashed"}`}
                  style={{ background: s?.color ?? "#ffffff", color: s?.ink ?? "#0f1419" }}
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

function PanelBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-h-0 rounded border-2 border-ink bg-panel p-2">
      <h2 className="mb-2 truncate text-sm font-black">{title}</h2>
      {children}
    </section>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number;
  sub?: string;
  tone?: "hold";
}) {
  return (
    <div
      className={`rounded border-2 p-2 ${tone ? "border-hold bg-hold-bg" : "border-ink bg-panel"}`}
    >
      <p className="text-xs font-semibold text-ink-3">{label}</p>
      <p className={`text-2xl font-black tabular-nums ${tone ? "text-hold" : ""}`}>
        {formatQty(value)}
      </p>
      {sub && <p className="text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

/** Staff given by the plant (2026-10-21). Forklift fleet is still a MOCK figure. Map counts
 * come from the plan. */
const PLANT_PEOPLE = 311;
const PLANT_FORKLIFTS = 5;

function PlantFacts() {
  const facts: [string, number, boolean][] = [
    ["Personal en planta", PLANT_PEOPLE, false],
    ["Montacargas", PLANT_FORKLIFTS, true],
    ["Máquinas", MACHINES.length, false],
    ["Espacios de cuarentena", ZONES.filter((z) => z.kind === "QUARANTINE").length, false],
    ["Zonas de almacén", ZONES.filter((z) => z.kind === "STORAGE").length, false],
  ];
  return (
    <PanelBox title="Planta">
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm">
        {facts.map(([label, value, mock]) => (
          <div key={label} className="contents">
            <dt className="text-ink-3">{label}</dt>
            <dd className="text-right font-black tabular-nums">
              {formatQty(value)}
              {mock && <span className="ml-1 text-xs font-normal text-ink-3">sim.</span>}
            </dd>
          </div>
        ))}
      </dl>
    </PanelBox>
  );
}

function Legend() {
  return (
    <PanelBox title="Estado de máquina (pantalla DCM)">
      <ul className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
        {STATUS_CODES.map((code) => {
          const s = statusStyle(code);
          return (
            <li key={code} className="flex items-center gap-2">
              <span
                className="inline-block h-3 w-5 rounded-sm border border-ink"
                style={{ background: s.color }}
              />
              {s.label}
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs text-ink-3">
        Modo: PO · M (manual) · SA (semi) · A (auto). Etiqueta blanca punteada = sin datos.
      </p>
    </PanelBox>
  );
}
