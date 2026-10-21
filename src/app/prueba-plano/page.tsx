import type { Metadata } from "next";
import { PLANT_IMAGE } from "@/plant-map/layout";

export const metadata: Metadata = { title: "Prueba de plano" };

/**
 * EXPERIMENT: the same piece of the plant three ways, to decide whether to keep the AI render or
 * draw the plan ourselves. Piece = middle aisle, machine rows 3-4 (incl. quarantine), the walkway
 * between them and the lower aisle. Not linked from the map.
 */
const W = 1170;
const H = 360;

/** Window of the render that corresponds to the piece (render pixels). */
const CROP = { x: 230, y: 440, w: W, h: H };

/** The drawn plan is orthogonal (no perspective): straight aisles, exact positions. */
const AISLE = 26;
const AISLES = {
  middle: 18,
  lower: 335,
  left: 277,
  right: 1146,
};
const WALKWAY_Y = 177;

type Cell = { id: string; label: string; x: number; y: number };
const ROW3: Cell[] = [
  { id: "M13", label: "M13", x: 54, y: 105 },
  { id: "M14", label: "325C", x: 193, y: 105 },
  { id: "M15", label: "325D", x: 364, y: 105 },
  { id: "M16", label: "M16", x: 504, y: 105 },
  { id: "M17", label: "350A", x: 653, y: 105 },
  { id: "M18", label: "M18", x: 803, y: 105 },
  { id: "M19", label: "350B", x: 970, y: 105 },
];
const ROW4: Cell[] = [
  { id: "M20", label: "350C", x: 185, y: 250 },
  { id: "M21", label: "M21", x: 357, y: 250 },
  { id: "M22", label: "350D", x: 504, y: 250 },
  { id: "M23", label: "375A", x: 661, y: 250 },
  { id: "M24", label: "M24", x: 995, y: 250 },
];
const QUARANTINE = { x: 829, y: 250, w: 140, h: 112 };

export default function PlanTestPage() {
  return (
    <main className="mx-auto flex max-w-[1240px] flex-col gap-5 p-4">
      <header>
        <h1 className="text-xl font-black">Prueba de plano: render vs. dibujado</h1>
        <p className="text-sm text-ink-3">
          El mismo pedazo de planta (pasillo central, filas 3 y 4 con la cuarentena, pasillo bajo).
          Los nombres de máquina en 2 y 3 son editables; en el render están pintados (“M”).
        </p>
      </header>
      <Panel n={1} title="Render actual (imagen generada)">
        <svg viewBox={`${CROP.x} ${CROP.y} ${CROP.w} ${CROP.h}`} className="block w-full">
          <image href={PLANT_IMAGE.src} width={PLANT_IMAGE.width} height={PLANT_IMAGE.height} />
        </svg>
      </Panel>
      <Panel n={2} title="Dibujado por código (vectorial puro)">
        <DrawnPlan machine="vector" />
      </Panel>
      <Panel n={3} title="Híbrido: plano dibujado + máquinas recortadas del render">
        <DrawnPlan machine="sprite" />
      </Panel>
    </main>
  );
}

function Panel({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded border-2 border-ink bg-panel">
      <h2 className="border-b-2 border-ink px-3 py-1.5 text-sm font-black">
        {n}. {title}
      </h2>
      {children}
    </section>
  );
}

function DrawnPlan({ machine }: { machine: "vector" | "sprite" }) {
  const id = machine; // unique ids per SVG on the same page
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Plano dibujado">
      <defs>
        <pattern id={`floor-${id}`} width={31} height={31} patternUnits="userSpaceOnUse">
          <rect width={31} height={31} fill="#35332f" />
          <path d="M0 0.5H31M0.5 0V31" stroke="#403e3a" strokeWidth={1} />
        </pattern>
        <pattern
          id={`hatch-${id}`}
          width={10}
          height={10}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width={10} height={10} fill="#b3121b" opacity={0.28} />
          <path d="M0 0V10" stroke="#ff4d4d" strokeWidth={2} opacity={0.5} />
        </pattern>
        <linearGradient id={`housing-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd84a" />
          <stop offset="1" stopColor="#e0a800" />
        </linearGradient>
        <filter id={`shadow-${id}`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx={3} dy={4} stdDeviation={3} floodColor="#000" floodOpacity={0.45} />
        </filter>
      </defs>

      <rect width={W} height={H} fill={`url(#floor-${id})`} />

      {/* aisles: green band with yellow edge lines */}
      <Aisle x={0} y={AISLES.middle - AISLE / 2} w={W} h={AISLE} />
      <Aisle x={0} y={AISLES.lower - AISLE / 2} w={W} h={AISLE} />
      <Aisle x={AISLES.left - AISLE / 2} y={AISLES.middle} w={AISLE} h={AISLES.lower - AISLES.middle} />
      <Aisle x={AISLES.right - AISLE / 2} y={AISLES.middle} w={AISLE} h={AISLES.lower - AISLES.middle} />
      <Crosswalk x={AISLES.left - AISLE / 2} y={AISLES.middle + AISLE / 2 + 4} />
      <Crosswalk x={AISLES.left - AISLE / 2} y={AISLES.lower - AISLE / 2 - 16} />

      {/* pedestrian walkway between rows */}
      <line
        x1={AISLES.left + AISLE / 2}
        y1={WALKWAY_Y}
        x2={AISLES.right - AISLE / 2}
        y2={WALKWAY_Y}
        stroke="#e9e4d8"
        strokeOpacity={0.55}
        strokeWidth={2}
        strokeDasharray="10 8"
      />
      <line
        x1={0}
        y1={WALKWAY_Y}
        x2={AISLES.left - AISLE / 2}
        y2={WALKWAY_Y}
        stroke="#e9e4d8"
        strokeOpacity={0.55}
        strokeWidth={2}
        strokeDasharray="10 8"
      />

      {/* quarantine */}
      <g transform={`translate(${QUARANTINE.x - QUARANTINE.w / 2} ${QUARANTINE.y - QUARANTINE.h / 2})`}>
        <rect width={QUARANTINE.w} height={QUARANTINE.h} fill={`url(#hatch-${id})`} />
        <rect
          width={QUARANTINE.w}
          height={QUARANTINE.h}
          fill="none"
          stroke="#e5202b"
          strokeWidth={3}
          strokeDasharray="2 3"
        />
        {[[20, 22], [44, 22], [96, 22], [120, 22], [20, 88], [120, 88]].map(([cx, cy]) => (
          <image
            key={`${cx}-${cy}`}
            href="/plant/crate.webp"
            x={cx - 11}
            y={cy - 11}
            width={22}
            height={22}
          />
        ))}
        <rect x={QUARANTINE.w / 2 - 42} y={QUARANTINE.h / 2 - 12} width={84} height={24} rx={3} fill="#8f0f16" />
        <text
          x={QUARANTINE.w / 2}
          y={QUARANTINE.h / 2 + 5}
          textAnchor="middle"
          fontSize={13}
          fontWeight={800}
          fill="#fff"
        >
          CUARENTENA
        </text>
      </g>

      {[...ROW3, ...ROW4].map((c) => (
        <MachineCell key={c.id} cell={c} kind={machine} id={id} />
      ))}
    </svg>
  );
}

function Aisle({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#2f9e44" />
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#f2c230" strokeWidth={2.5} />
    </g>
  );
}

function Crosswalk({ x, y }: { x: number; y: number }) {
  return (
    <g>
      {[0, 4, 8, 12].map((d) => (
        <rect key={d} x={x + 3} y={y + d} width={AISLE - 6} height={2} fill="#f4f4f4" />
      ))}
    </g>
  );
}

function MachineCell({ cell, kind, id }: { cell: Cell; kind: "vector" | "sprite"; id: string }) {
  const cw = 124;
  const ch = 100;
  return (
    <g transform={`translate(${cell.x - cw / 2} ${cell.y - ch / 2})`}>
      {/* safety marking around the machine */}
      <rect width={cw} height={ch} fill="#00000022" stroke="#f2c230" strokeWidth={2.5} />
      {kind === "vector" ? (
        <g transform="translate(10 8)" filter={`url(#shadow-${id})`}>
          <VectorMachine id={id} />
        </g>
      ) : (
        <image href="/plant/machine.webp" x={4} y={2} width={116} height={80} />
      )}
      <image href="/plant/crate.webp" x={cw - 26} y={ch - 50} width={18} height={18} />
      <rect x={cw / 2 - 26} y={ch - 22} width={52} height={18} rx={3} fill="#fff" stroke="#0f1419" strokeWidth={1.5} />
      <text x={cw / 2} y={ch - 9} textAnchor="middle" fontSize={12} fontWeight={800} fill="#0f1419">
        {cell.label}
      </text>
    </g>
  );
}

/** Die-cast machine, top view, drawn with shapes (~100 × 60). */
function VectorMachine({ id }: { id: string }) {
  return (
    <g>
      {/* base frame */}
      <rect x={0} y={14} width={104} height={44} rx={3} fill="#2b2f36" />
      {/* main housing (clamp unit) */}
      <rect x={4} y={4} width={46} height={40} rx={3} fill={`url(#housing-${id})`} stroke="#8a6a00" strokeWidth={1} />
      <rect x={8} y={8} width={38} height={10} rx={2} fill="#ffe680" opacity={0.7} />
      {/* injection unit */}
      <rect x={50} y={22} width={44} height={16} rx={2} fill="#3a3f47" />
      <rect x={56} y={25} width={30} height={10} rx={5} fill="#c7ccd3" />
      {/* control cabinet with screen */}
      <rect x={60} y={2} width={24} height={18} rx={2} fill="#1f2328" />
      <rect x={64} y={6} width={16} height={9} rx={1} fill="#9fe6ff" opacity={0.85} />
      {/* hydraulic motor */}
      <circle cx={92} cy={14} r={9} fill="#2f5fb0" stroke="#1b3b75" strokeWidth={1.5} />
      <circle cx={92} cy={14} r={3.5} fill="#8fb4f0" />
      {/* safety door (white panel) */}
      <rect x={34} y={40} width={22} height={14} rx={1.5} fill="#f2f2f2" stroke="#9aa4ae" />
    </g>
  );
}
