"use client";

import { useEffect, useState } from "react";
import { formatQty } from "@/ui/format";
import { modeName, statusStyle, type MachineStatus } from "@/symphony/status";
import { shiftCounts, shiftLabel, type ShiftCount } from "@/symphony/shifts";

/**
 * What the die cast monitoring screen shows when a machine is opened (its detail panel): machine,
 * die/part, past hour performance, shots made (hourly / daily) and shot counts by shift. Same
 * data and same math as that screen; colors for good/scrap shots copied from it.
 */
const GOOD = "#288EEB";
const SCRAP = "#FD6787";

export function MachineDetail({
  name,
  status,
  hour,
  timeZone,
  onClose,
}: {
  name: string;
  status: MachineStatus;
  /** Service clock hour: hourlyShots[0] is this hour. */
  hour: number;
  timeZone: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const d = status.detail;
  const s = statusStyle(status.status);
  const potential = d.avgCycleTime > 0 ? Math.round(3600 / d.avgCycleTime) : 0;
  const { last, current } = shiftCounts(d.hourlyShots, d.hourlyScrap, hour);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${name}: detalle`}
        className="flex max-h-full w-full max-w-5xl flex-col gap-3 overflow-y-auto rounded border-2 border-ink bg-canvas p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center gap-3">
          <h2 className="text-xl font-black">{name}</h2>
          <span
            className="rounded border border-ink px-2 text-sm font-bold"
            style={{ background: s.color, color: s.ink }}
          >
            {s.label} · {modeName(status.mode)}
          </span>
          <span className="text-xs text-ink-3">Pantalla DCM, en vivo · se actualiza cada 15 s</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded border-2 border-ink bg-panel px-3 py-1 text-sm font-bold"
          >
            Cerrar
          </button>
        </header>

        <div className="grid grid-cols-3 gap-3">
          <Fields
            title="Máquina"
            rows={[
              ["Serial", status.ser],
              ["Marca", d.make],
              ["Modelo / tamaño", d.model],
              ["Estado", s.label],
              ["Modo", modeName(status.mode)],
              [
                "Último disparo",
                status.lastShot ? formatDateTime(status.lastShot, timeZone) : null,
              ],
              ["Tiempo de ciclo", `${status.cycleTime.toFixed(1)} s`],
              ["Contador de disparos", formatQty(d.shotCount)],
            ]}
          />
          <Fields
            title="Molde / parte"
            rows={[
              ["Molde", d.dieId],
              ["Número de parte", status.part],
              ["Nombre de parte", status.partName],
              ["Cliente", d.customer],
            ]}
          />
          <Fields
            title="Última hora"
            rows={[
              ["Ciclo promedio", `${d.avgCycleTime.toFixed(1)} s`],
              ["Disparos posibles / h", formatQty(potential)],
              [
                "Disparos estándar / h",
                d.standardPerHour > 0 ? d.standardPerHour.toFixed(1) : null,
              ],
              ["Disparos reales / h", formatQty(d.ok + d.outOfProcess + d.faulted)],
              ["Desempeño", `${(status.perf * 100).toFixed(1)} %`],
              ["OK", formatQty(d.ok)],
              ["Fuera de límite de proceso", formatQty(d.outOfProcess)],
              ["Con falla", formatQty(d.faulted)],
            ]}
          />
        </div>

        <div className="grid grid-cols-[3fr_2fr] gap-3 rounded border-2 border-ink bg-panel p-3">
          <ShotsChart status={status} hour={hour} timeZone={timeZone} />
          <section>
            <h3 className="text-center text-sm font-black">Disparos por turno</h3>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <ShiftDonut title="Turno anterior" count={last} />
              <ShiftDonut title="Este turno" count={current} />
            </div>
            <p className="mt-2 flex justify-center gap-4 text-xs">
              <Swatch color={GOOD} label="Buenos" />
              <Swatch color={SCRAP} label="Scrap" />
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

function Fields({ title, rows }: { title: string; rows: [string, string | null][] }) {
  return (
    <section className="rounded border-2 border-ink bg-panel p-2">
      <h3 className="mb-1 text-sm font-black">{title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-3">{label}</dt>
            <dd className="truncate text-right font-bold tabular-nums" title={value ?? undefined}>
              {value ?? "N/A"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const CHART = { w: 520, h: 230, left: 40, bottom: 22, top: 8 };

/** Shots made per hour (last 24) or per day (last 10), oldest on the left, like the screen. */
function ShotsChart({
  status,
  hour,
  timeZone,
}: {
  status: MachineStatus;
  hour: number;
  timeZone: string;
}) {
  const [daily, setDaily] = useState(false);
  const d = status.detail;
  const shots = daily ? d.dailyShots : d.hourlyShots;
  const scrap = daily ? d.dailyScrap : d.hourlyScrap;
  const bars = shots
    .map((total, ago) => ({
      total,
      scrap: scrap[ago] ?? 0,
      label: daily ? dayLabel(ago, timeZone) : hourLabel(hour, ago),
      when: daily
        ? ago === 0
          ? "hoy"
          : `hace ${ago} d`
        : ago === 0
          ? "hora actual"
          : `hace ${ago} h`,
    }))
    .reverse();

  const max = niceMax(Math.max(...shots));
  const plotH = CHART.h - CHART.bottom - CHART.top;
  const plotW = CHART.w - CHART.left;
  const step = plotW / bars.length;
  const barW = Math.max(4, step - 2); // 2px gap between bars
  const y = (v: number) => CHART.top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-sm font-black">Disparos realizados</h3>
        <div className="ml-auto flex overflow-hidden rounded border border-ink text-xs font-bold">
          {[
            [false, "Por hora"],
            [true, "Por día"],
          ].map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setDaily(value as boolean)}
              className={daily === value ? "bg-ink px-2 py-0.5 text-white" : "bg-panel px-2 py-0.5"}
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>
      <svg
        viewBox={`0 0 ${CHART.w} ${CHART.h}`}
        className="w-full"
        role="img"
        aria-label="Disparos realizados"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={CHART.left}
              x2={CHART.w}
              y1={y(t)}
              y2={y(t)}
              stroke="#cfd5db"
              strokeWidth={1}
            />
            <text x={CHART.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#6b7580">
              {formatQty(t)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = CHART.left + i * step + (step - barW) / 2;
          const good = b.total - b.scrap;
          return (
            <g key={i}>
              <title>{`${b.label} (${b.when}): ${formatQty(b.total)} disparos · ${formatQty(good)} buenos · ${formatQty(b.scrap)} scrap`}</title>
              {/* hit target: the whole column, bigger than the bar */}
              <rect
                x={CHART.left + i * step}
                y={CHART.top}
                width={step}
                height={plotH}
                fill="transparent"
              />
              {good > 0 && (
                <Bar x={x} w={barW} y0={y(0)} y1={y(good)} color={GOOD} rounded={b.scrap === 0} />
              )}
              {b.scrap > 0 && (
                <Bar
                  x={x}
                  w={barW}
                  y0={y(good) - (good > 0 ? 2 : 0)}
                  y1={y(b.total)}
                  color={SCRAP}
                  rounded
                />
              )}
              <text
                x={x + barW / 2}
                y={CHART.h - 6}
                textAnchor="middle"
                fontSize={daily ? 11 : 9}
                fill="#0f1419"
              >
                {b.label}
              </text>
            </g>
          );
        })}
        <line x1={CHART.left} x2={CHART.w} y1={y(0)} y2={y(0)} stroke="#0f1419" strokeWidth={1} />
      </svg>
    </section>
  );
}

/** Bar from y0 (bottom) up to y1, top corners rounded when it is the end of the stack. */
function Bar({
  x,
  w,
  y0,
  y1,
  color,
  rounded,
}: {
  x: number;
  w: number;
  y0: number;
  y1: number;
  color: string;
  rounded: boolean;
}) {
  const h = Math.max(0, y0 - y1);
  if (h === 0) return null;
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  return (
    <path
      d={`M${x} ${y0}V${y1 + r}Q${x} ${y1} ${x + r} ${y1}H${x + w - r}Q${x + w} ${y1} ${x + w} ${y1 + r}V${y0}Z`}
      fill={color}
    />
  );
}

function ShiftDonut({ title, count }: { title: string; count: ShiftCount }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const goodLen = count.total > 0 ? (count.good / count.total) * C : 0;
  return (
    <figure className="flex flex-col items-center">
      <figcaption className="text-center">
        <span className="block text-sm font-black">{title}</span>
        <span className="block text-xs text-ink-3">{shiftLabel(count.shift)}</span>
      </figcaption>
      <svg
        viewBox="0 0 140 140"
        className="w-36"
        role="img"
        aria-label={`${title}: ${count.total} disparos`}
      >
        <title>{`${formatQty(count.good)} buenos · ${formatQty(count.scrap)} scrap`}</title>
        <circle
          cx={70}
          cy={70}
          r={R}
          fill="none"
          stroke={count.total ? SCRAP : "#e3e7eb"}
          strokeWidth={26}
        />
        {goodLen > 0 && (
          <circle
            cx={70}
            cy={70}
            r={R}
            fill="none"
            stroke={GOOD}
            strokeWidth={26}
            strokeDasharray={`${goodLen} ${C}`}
            transform="rotate(-90 70 70)"
          />
        )}
        <text x={70} y={60} textAnchor="middle" fontSize={11} fill="#6b7580">
          Total
        </text>
        <text x={70} y={80} textAnchor="middle" fontSize={22} fontWeight={900} fill="#0f1419">
          {formatQty(count.total)}
        </text>
        <text x={70} y={95} textAnchor="middle" fontSize={11} fill="#6b7580">
          disparos
        </text>
      </svg>
      <p className="text-xs">
        {formatQty(count.good)} buenos{count.scrap > 0 && ` · ${formatQty(count.scrap)} scrap`}
      </p>
    </figure>
  );
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block h-3 w-4 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

/** 12 h clock label of the hour `ago` hours before `hour` (the screen labels bars 9, 10, … 8). */
function hourLabel(hour: number, ago: number): string {
  const h = (((hour - ago) % 24) + 24) % 24;
  return String(h % 12 === 0 ? 12 : h % 12);
}

function dayLabel(ago: number, timeZone: string): string {
  const day = new Date(Date.now() - ago * 86_400_000);
  return new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short" })
    .format(day)
    .replace(".", "");
}

function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** Round the axis top up to 1, 2, 2.5 or 5 × 10ⁿ so the 4 grid lines land on round numbers. */
function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}
