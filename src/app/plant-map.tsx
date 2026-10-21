"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { nextStep, type PlantLoad, type PlantMap } from "@/atlas/plant";
import type { DisplayStatus } from "@/atlas/status";
import { formatMinutes, formatQty, formatTime, minutesBetween } from "@/ui/format";
import { aislePath } from "@/plant-map/aisle-path";
import { MACHINES, PLANT_IMAGE, type MachineSlot, type Point } from "@/plant-map/layout";
import { buildReplayJobs } from "@/plant-map/replay";
import { ZONES } from "@/plant-map/walkways";
import { provisionalMachines } from "@/plant-map/placement";
import { StatusBadge } from "@/ui/status-badge";
import { Simulation } from "./simulation";

/** Positions only change with a scan; 30 s keeps a wall screen current without hammering the DB. */
const REFRESH_MS = 30_000;
/** Rows a panel list shows before "+N más" (the screen never scrolls). */
const LIST_MAX = 8;

const C = {
  hold: "#b3121b",
  warn: "#d97a00",
  wait: "#2a78d6",
  ok: "#1baf7a",
  done: "#9aa4ae",
  next: "#ffd166",
  ink: "#0f1419",
};

/** The most urgent status on a machine decides its marker color (count + "H" also say it). */
const URGENCY: DisplayStatus[] = ["HOLD", "BLOCKED", "REWORK", "WAITING", "OK"];
function markerColor(loads: PlantLoad[]): string {
  const worst = URGENCY.find((s) => loads.some((l) => l.status === s));
  if (worst === "HOLD" || worst === "BLOCKED") return C.hold;
  if (worst === "REWORK") return C.warn;
  if (worst === "WAITING") return C.wait;
  return C.ok;
}

/** Floor drawn well past the render, so any screen shape is covered (the SVG shows it beyond the viewBox). */
const FLOOR_BOUNDS = {
  x: -PLANT_IMAGE.width * 2,
  y: -PLANT_IMAGE.height * 2,
  width: PLANT_IMAGE.width * 5,
  height: PLANT_IMAGE.height * 5,
};

const pts = (p: Point[]) => p.map((q) => `${q.x},${q.y}`).join(" ");

export function PlantMapView({ data, timeZone }: { data: PlantMap; timeZone: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  const placement = useMemo(() => provisionalMachines(data.processCodes), [data.processCodes]);
  const machineOf = (code: string) => placement.get(code) ?? null;

  const [selMachine, setSelMachine] = useState<string | null>(null);
  const [selLoad, setSelLoad] = useState<string | null>(null);

  const byMachine = useMemo(() => {
    const m = new Map<string, PlantLoad[]>();
    for (const l of data.loads) {
      const slot = placement.get(l.currentProcessCode);
      if (!slot) continue;
      m.set(slot.id, [...(m.get(slot.id) ?? []), l]);
    }
    return m;
  }, [data.loads, placement]);

  // Machine → process label (phase 1 placement made visible, so nobody mistakes it for reality).
  const processAt = useMemo(() => {
    const m = new Map<string, { slot: MachineSlot; codes: string[] }>();
    for (const [code, slot] of placement) {
      const e = m.get(slot.id) ?? { slot, codes: [] };
      e.codes.push(code);
      m.set(slot.id, e);
    }
    return m;
  }, [placement]);

  // Always visible: every load waiting for the forklift, current machine → next machine.
  const moves = useMemo(() => {
    const m = new Map<string, { from: MachineSlot; to: MachineSlot; count: number }>();
    for (const l of data.loads) {
      if (!l.waitingMove || l.status !== "WAITING") continue;
      const n = nextStep(l);
      const from = machineOf(l.currentProcessCode);
      const to = n && machineOf(n.processCode);
      if (!from || !to || from.id === to.id) continue;
      const k = `${from.id}>${to.id}`;
      m.set(k, { from, to, count: (m.get(k)?.count ?? 0) + 1 });
    }
    return [...m.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loads, placement]);

  // Forklift animation replays these real routes (visual only, never writes or moves a load).
  const replayJobs = useMemo(
    () => buildReplayJobs(data.replayRoutes, (code) => placement.get(code) ?? null),
    [data.replayRoutes, placement],
  );

  const load = data.loads.find((l) => l.code === selLoad) ?? null;
  const waiting = data.loads.filter((l) => l.waitingMove && l.status === "WAITING");
  const onHold = data.loads.filter((l) => l.status === "HOLD" || l.status === "BLOCKED").length;
  const [pre, wh] = data.offFloor;

  return (
    <div className="grid h-[calc(100dvh-4rem)] min-h-[32rem] grid-cols-[1fr_22rem] gap-3">
      <div className="relative min-h-0 overflow-hidden rounded border-2 border-ink bg-[#383632]">
        <svg
          viewBox={`0 0 ${PLANT_IMAGE.width} ${PLANT_IMAGE.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full"
          role="img"
          aria-label="Mapa de planta con las cargas en producción"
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
          <Simulation jobs={replayJobs} />
          {load && <rect {...FLOOR_BOUNDS} fill="#000" opacity={0.45} />}

          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill={C.next} />
            </marker>
          </defs>

          {!load &&
            moves.map((mv) => (
              <polyline
                key={`${mv.from.id}>${mv.to.id}`}
                points={pts(aislePath(mv.from, mv.to))}
                fill="none"
                stroke={C.next}
                strokeWidth={Math.min(4 + mv.count * 2, 14)}
                strokeLinejoin="round"
                strokeDasharray="18 10"
                markerEnd="url(#arrow)"
                opacity={0.9}
                className="plant-flow"
              >
                <title>{`${mv.count} carga(s) esperando montacargas: ${mv.from.id} → ${mv.to.id}`}</title>
              </polyline>
            ))}


          {[...processAt.values()].map(({ slot, codes }) => {
            const here = byMachine.get(slot.id) ?? [];
            const selected = selMachine === slot.id;
            const hasHold = here.some((l) => l.status === "HOLD" || l.status === "BLOCKED");
            return (
              <g
                key={slot.id}
                role="button"
                tabIndex={0}
                aria-label={`Máquina ${slot.id}, proceso ${codes.join(", ")}: ${here.length} cargas`}
                className="cursor-pointer outline-none"
                onClick={() => {
                  setSelMachine(selected ? null : slot.id);
                  setSelLoad(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelMachine(selected ? null : slot.id);
                    setSelLoad(null);
                  }
                }}
              >
                <rect
                  x={slot.x - 34}
                  y={slot.y + 22}
                  width={68}
                  height={24}
                  rx={4}
                  fill={selected ? C.next : "#ffffffe6"}
                  stroke={C.ink}
                  strokeWidth={2}
                />
                <text
                  x={slot.x}
                  y={slot.y + 40}
                  textAnchor="middle"
                  fontSize={17}
                  fontWeight={800}
                  fill={C.ink}
                >
                  {codes.length > 1 ? `${codes[0]}+${codes.length - 1}` : codes[0]}
                </text>
                {/* With a route shown, counts would cover its step numbers: route only. */}
                {!load && here.length > 0 && (
                  <>
                    <circle
                      cx={slot.x}
                      cy={slot.y - 12}
                      r={27}
                      fill={markerColor(here)}
                      stroke={selected ? C.next : "#fff"}
                      strokeWidth={selected ? 7 : 4}
                    />
                    <text
                      x={slot.x}
                      y={slot.y - 3}
                      textAnchor="middle"
                      fontSize={26}
                      fontWeight={900}
                      fill="#fff"
                    >
                      {here.length}
                    </text>
                  </>
                )}
                {!load && hasHold && (
                  <>
                    <rect x={slot.x + 14} y={slot.y - 52} width={26} height={26} rx={3} fill={C.hold} stroke="#fff" strokeWidth={3} />
                    <text x={slot.x + 27} y={slot.y - 32} textAnchor="middle" fontSize={18} fontWeight={900} fill="#fff">
                      H
                    </text>
                  </>
                )}
              </g>
            );
          })}

          {load && <RouteOverlay load={load} machineOf={machineOf} />}
        </svg>
        <p className="absolute bottom-2 left-2 rounded bg-white/90 px-2 py-1 text-xs font-semibold text-ink">
          Fase 1: cada proceso tiene una máquina provisional (no es la máquina real). Posición = último escaneo.
        </p>
      </div>

      <aside className="flex min-h-0 flex-col gap-3 overflow-hidden">
        {load ? (
          <LoadPanel load={load} timeZone={timeZone} machineOf={machineOf} onClose={() => setSelLoad(null)} />
        ) : selMachine ? (
          <MachinePanel
            id={selMachine}
            codes={processAt.get(selMachine)?.codes ?? []}
            loads={byMachine.get(selMachine) ?? []}
            generatedAt={data.generatedAt}
            onPick={setSelLoad}
            onClose={() => setSelMachine(null)}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="En piso" value={data.loads.length} sub={`${formatQty(data.loads.reduce((a, l) => a + l.quantity, 0))} pzs`} />
              <Stat label="HOLD / bloqueadas" value={onHold} tone={onHold ? "hold" : undefined} />
              <Stat label="Pre-almacén" value={pre.loads} sub={`${formatQty(pre.pieces)} pzs`} />
              <Stat label="Almacén" value={wh.loads} sub={`${formatQty(wh.pieces)} pzs`} />
            </div>
            <PlantFacts />
            <PanelBox title={`Esperando montacargas (${waiting.length})`}>
              <LoadList
                loads={waiting}
                generatedAt={data.generatedAt}
                onPick={setSelLoad}
                empty="Ninguna carga esperando movimiento."
                describe={(l) => {
                  const n = nextStep(l);
                  return `${l.currentProcessCode} → ${n ? n.processCode : "Pre-almacén"}`;
                }}
              />
            </PanelBox>
            <Legend replayed={data.replayRoutes.length} />
          </>
        )}
        <p className="mt-auto text-xs text-ink-3">
          Actualizado {formatTime(data.generatedAt, timeZone)} · se actualiza cada 30 s
        </p>
      </aside>
    </div>
  );
}

function RouteOverlay({
  load,
  machineOf,
}: {
  load: PlantLoad;
  machineOf: (code: string) => MachineSlot | null;
}) {
  const steps = load.steps.filter((s) => s.status !== "SKIPPED");
  const next = nextStep(load);
  const legs = steps.slice(1).flatMap((to, i) => {
    const from = steps[i];
    const a = machineOf(from.processCode);
    const b = machineOf(to.processCode);
    if (!a || !b || a.id === b.id) return [];
    const kind =
      to.position <= load.currentPosition ? "done" : from.position === load.currentPosition ? "next" : "todo";
    return [{ key: `${from.position}-${to.position}`, points: aislePath(a, b), kind }];
  });
  // Step numbers per machine (a rework can bring a load back to the same machine).
  const stops = new Map<string, { slot: MachineSlot; nums: number[]; state: "done" | "current" | "next" | "todo" }>();
  steps.forEach((s, i) => {
    const slot = machineOf(s.processCode);
    if (!slot) return;
    const state =
      s.position === load.currentPosition
        ? "current"
        : s.position === next?.position
          ? "next"
          : s.status === "COMPLETED"
            ? "done"
            : "todo";
    const e = stops.get(slot.id);
    const rank = { current: 3, next: 2, todo: 1, done: 0 };
    if (e) {
      e.nums.push(i + 1);
      if (rank[state] > rank[e.state]) e.state = state;
    } else stops.set(slot.id, { slot, nums: [i + 1], state });
  });
  return (
    <g pointerEvents="none">
      {legs.map((l) => (
        <polyline
          key={l.key}
          points={pts(l.points)}
          fill="none"
          strokeLinejoin="round"
          stroke={l.kind === "done" ? C.done : l.kind === "next" ? C.next : "#fff"}
          strokeWidth={l.kind === "next" ? 12 : 7}
          strokeDasharray={l.kind === "done" ? undefined : l.kind === "next" ? "18 10" : "6 10"}
          markerEnd={l.kind === "next" ? "url(#arrow)" : undefined}
          className={l.kind === "next" ? "plant-flow" : undefined}
        />
      ))}
      {[...stops.values()].map(({ slot, nums, state }) => (
        <g key={slot.id}>
          <circle
            cx={slot.x}
            cy={slot.y - 12}
            r={state === "current" ? 34 : 24}
            fill={state === "done" ? C.done : state === "current" ? C.wait : state === "next" ? C.next : "#fff"}
            stroke={C.ink}
            strokeWidth={state === "current" ? 6 : 3}
          />
          <text
            x={slot.x}
            y={slot.y - 4}
            textAnchor="middle"
            fontSize={nums.length > 1 ? 17 : 22}
            fontWeight={900}
            fill={state === "current" ? "#fff" : C.ink}
          >
            {nums.join("·")}
          </text>
        </g>
      ))}
    </g>
  );
}

function LoadPanel({
  load,
  timeZone,
  machineOf,
  onClose,
}: {
  load: PlantLoad;
  timeZone: string;
  machineOf: (code: string) => MachineSlot | null;
  onClose: () => void;
}) {
  const next = nextStep(load);
  const steps = load.steps.filter((s) => s.status !== "SKIPPED");
  return (
    <PanelBox
      title={load.display}
      action={<CloseButton onClose={onClose} />}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={load.status} />
        <span className="font-semibold">{load.partNumber}</span>
        <span>{formatQty(load.quantity)} pzs</span>
      </div>
      <dl className="mt-2 grid grid-cols-[6rem_1fr] gap-x-2 gap-y-1 text-sm">
        <dt className="text-ink-3">Ahora</dt>
        <dd className="font-semibold">
          {load.currentProcessCode} {load.currentProcessName}
          {load.arrivedAt && <span className="font-normal text-ink-3"> · desde {formatTime(load.arrivedAt, timeZone)}</span>}
        </dd>
        <dt className="text-ink-3">Estado</dt>
        <dd>{load.waitingMove ? "Paso terminado, espera montacargas" : "En proceso"}</dd>
        <dt className="text-ink-3">Siguiente</dt>
        <dd className="font-semibold">
          {next ? `${next.processCode} ${next.processName} (${machineOf(next.processCode)?.id ?? "—"})` : "Pre-almacén"}
        </dd>
      </dl>
      <ol className="mt-3 flex flex-col gap-0.5 text-sm">
        {steps.slice(0, 14).map((s, i) => {
          const isCurrent = s.position === load.currentPosition;
          return (
            <li
              key={s.position}
              className={`flex gap-2 rounded px-1 ${isCurrent ? "bg-wait-bg font-bold" : s.status === "COMPLETED" ? "text-ink-3" : ""}`}
            >
              <span className="w-5 text-right tabular-nums">{i + 1}</span>
              <span className="w-12">{s.processCode}</span>
              <span className="flex-1 truncate">{s.processName}</span>
              {s.kind === "REWORK" && <span className="text-xs font-bold text-warn">RETRAB.</span>}
              <span className="text-xs text-ink-3">{machineOf(s.processCode)?.id}</span>
            </li>
          );
        })}
        {steps.length > 14 && <li className="text-xs text-ink-3">+{steps.length - 14} pasos más</li>}
      </ol>
    </PanelBox>
  );
}

function MachinePanel({
  id,
  codes,
  loads,
  generatedAt,
  onPick,
  onClose,
}: {
  id: string;
  codes: string[];
  loads: PlantLoad[];
  generatedAt: string;
  onPick: (code: string) => void;
  onClose: () => void;
}) {
  const name = loads[0]?.currentProcessName;
  return (
    <PanelBox
      title={`${id} · ${codes.join(", ")}${name ? ` ${name}` : ""} (${loads.length})`}
      action={<CloseButton onClose={onClose} />}
    >
      <LoadList
        loads={loads}
        generatedAt={generatedAt}
        onPick={onPick}
        empty="Ninguna carga en esta máquina."
        describe={(l) => (l.waitingMove ? "espera montacargas" : "en proceso")}
      />
    </PanelBox>
  );
}

function LoadList({
  loads,
  generatedAt,
  onPick,
  empty,
  describe,
}: {
  loads: PlantLoad[];
  generatedAt: string;
  onPick: (code: string) => void;
  empty: string;
  describe: (l: PlantLoad) => string;
}) {
  if (!loads.length) return <p className="text-sm text-ink-3">{empty}</p>;
  // Longest at its step first: that's what needs attention.
  const sorted = [...loads].sort((a, b) => (a.arrivedAt ?? "").localeCompare(b.arrivedAt ?? ""));
  return (
    <ul className="flex flex-col gap-1">
      {sorted.slice(0, LIST_MAX).map((l) => {
        const min = minutesBetween(l.arrivedAt, generatedAt);
        return (
          <li key={l.code}>
            <button
              onClick={() => onPick(l.code)}
              className="flex w-full items-center gap-2 rounded border border-line px-2 py-1 text-left text-sm hover:bg-canvas"
            >
              <span className="flex-1">
                <span className="block font-bold">{l.display}</span>
                <span className="block text-xs text-ink-3">
                  {l.partNumber} · {formatQty(l.quantity)} pzs · {describe(l)}
                  {min !== null && ` · ${formatMinutes(min)}`}
                </span>
              </span>
              <StatusBadge status={l.status} />
            </button>
          </li>
        );
      })}
      {loads.length > LIST_MAX && (
        <li className="text-xs text-ink-3">+{loads.length - LIST_MAX} más</li>
      )}
    </ul>
  );
}

function PanelBox({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-h-0 rounded border-2 border-ink bg-panel p-2">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="flex-1 truncate text-sm font-black">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button onClick={onClose} className="rounded border border-ink px-2 text-sm font-bold hover:bg-canvas">
      Cerrar
    </button>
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
    <div className={`rounded border-2 p-2 ${tone ? "border-hold bg-hold-bg" : "border-ink bg-panel"}`}>
      <p className="text-xs font-semibold text-ink-3">{label}</p>
      <p className={`text-2xl font-black tabular-nums ${tone ? "text-hold" : ""}`}>{formatQty(value)}</p>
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

function Legend({ replayed }: { replayed: number }) {
  const dot = (color: string) => (
    <span className="inline-block h-3 w-3 rounded-full border border-ink" style={{ background: color }} />
  );
  return (
    <PanelBox title="Cómo leer el mapa">
      <ul className="flex flex-col gap-1 text-xs">
        <li className="flex items-center gap-2">{dot(C.ok)} Número = cargas en la máquina (todas OK)</li>
        <li className="flex items-center gap-2">{dot(C.wait)} Hay cargas esperando montacargas</li>
        <li className="flex items-center gap-2">{dot(C.warn)} Hay cargas en retrabajo</li>
        <li className="flex items-center gap-2">{dot(C.hold)} Hay cargas en HOLD o bloqueadas (cuadro “H”)</li>
        <li className="flex items-center gap-2">
          <span className="inline-block h-1 w-5" style={{ background: C.next }} /> Movimiento pendiente → siguiente proceso
        </li>
        <li>
          Montacargas: repiten la ruta real de las últimas {replayed} cargas de ATLAS
          (fusión → máquinas → almacén). Es solo animación: no mueven ni registran nada.
        </li>
        <li>Personas y cajas en cuarentena/almacén = simulación decorativa.</li>
        <li>Etiqueta blanca = proceso asignado a la máquina. Toca una máquina o carga para ver su ruta.</li>
      </ul>
    </PanelBox>
  );
}
