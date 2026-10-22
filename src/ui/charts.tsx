/**
 * Small SVG charts shared by the machine detail and the production screen. Good/scrap colors are
 * the die cast monitoring screen's own (Scripts/Overview/overviewDetail.js), so they read the same
 * as the screen the plant already knows. Each bar carries a <title> tooltip over a full-column hit
 * target. No hooks: usable from server and client components.
 */
import { formatQty } from "./format";

export const GOOD = "#288EEB";
export const SCRAP = "#FD6787";
const GRID = "#cfd5db";
const MUTED = "#6b7580";
const INK = "#0f1419";

export type BarDatum = {
  label: string;
  /** Bottom segment (good shots, or the single value). */
  value: number;
  /** Optional top segment (scrap). */
  scrap?: number;
  title: string;
};

/**
 * Vertical bars, oldest/first on the left, one y-axis starting at 0. With `scrap`, each bar is
 * good (bottom) + scrap (top) with a 2px gap. `reference` draws a dashed line (e.g. 100 %).
 */
export function BarChart({
  bars,
  width = 520,
  height = 220,
  color = GOOD,
  reference,
  unit = "",
  labelSize = 10,
  ariaLabel,
}: {
  bars: BarDatum[];
  width?: number;
  height?: number;
  color?: string;
  reference?: { value: number; label: string };
  unit?: string;
  labelSize?: number;
  ariaLabel: string;
}) {
  const left = 44;
  const top = 10;
  const bottom = 20;
  const peak = Math.max(...bars.map((b) => b.value + (b.scrap ?? 0)), reference?.value ?? 0);
  const max = niceMax(peak);
  const plotH = height - bottom - top;
  const step = (width - left) / Math.max(1, bars.length);
  const barW = Math.max(3, Math.min(48, step - 2)); // 2px surface gap between bars
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-full w-full"
      role="img"
      aria-label={ariaLabel}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={width} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
          <text x={left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={MUTED}>
            {formatQty(t)}
            {unit}
          </text>
        </g>
      ))}
      {bars.map((b, i) => {
        const x = left + i * step + (step - barW) / 2;
        const scrap = b.scrap ?? 0;
        return (
          <g key={i}>
            <title>{b.title}</title>
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {b.value > 0 && (
              <Bar x={x} w={barW} y0={y(0)} y1={y(b.value)} color={color} rounded={scrap === 0} />
            )}
            {scrap > 0 && (
              <Bar
                x={x}
                w={barW}
                y0={y(b.value) - (b.value > 0 ? 2 : 0)}
                y1={y(b.value + scrap)}
                color={SCRAP}
                rounded
              />
            )}
            <text
              x={x + barW / 2}
              y={height - 5}
              textAnchor="middle"
              fontSize={labelSize}
              fill={INK}
            >
              {b.label}
            </text>
          </g>
        );
      })}
      {reference && (
        <g>
          <line
            x1={left}
            x2={width}
            y1={y(reference.value)}
            y2={y(reference.value)}
            stroke={INK}
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <text x={width - 2} y={y(reference.value) - 4} textAnchor="end" fontSize={11} fill={INK}>
            {reference.label}
          </text>
        </g>
      )}
      <line x1={left} x2={width} y1={y(0)} y2={y(0)} stroke={INK} strokeWidth={1} />
    </svg>
  );
}

/** Bar from y0 (bottom) up to y1, top corners rounded when it is the end of the stack. */
function Bar(props: {
  x: number;
  w: number;
  y0: number;
  y1: number;
  color: string;
  rounded: boolean;
}) {
  const { x, w, y0, y1, color, rounded } = props;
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

/** Good vs scrap ring with the total in the middle (the screen's shift donut). */
export function Donut({
  good,
  scrap,
  label,
  className = "w-36",
}: {
  good: number;
  scrap: number;
  label: string;
  className?: string;
}) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const total = good + scrap;
  const goodLen = total > 0 ? (good / total) * C : 0;
  return (
    <svg viewBox="0 0 140 140" className={className} role="img" aria-label={`${label}: ${total}`}>
      <title>{`${formatQty(good)} buenos · ${formatQty(scrap)} scrap`}</title>
      <circle
        cx={70}
        cy={70}
        r={R}
        fill="none"
        stroke={total ? SCRAP : "#e3e7eb"}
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
      <text x={70} y={60} textAnchor="middle" fontSize={11} fill={MUTED}>
        Total
      </text>
      <text x={70} y={80} textAnchor="middle" fontSize={22} fontWeight={900} fill={INK}>
        {formatQty(total)}
      </text>
      <text x={70} y={95} textAnchor="middle" fontSize={11} fill={MUTED}>
        {label}
      </text>
    </svg>
  );
}

export function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className="inline-block h-3 w-4 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

/** 12 h clock label of the hour `ago` hours before `hour` (the screen labels bars 9, 10, … 8). */
export function hourLabel(hour: number, ago: number): string {
  const h = (((hour - ago) % 24) + 24) % 24;
  return String(h % 12 === 0 ? 12 : h % 12);
}

export function dayLabel(ago: number, timeZone: string): string {
  const day = new Date(Date.now() - ago * 86_400_000);
  return new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short" })
    .format(day)
    .replace(".", "");
}

/** Round the axis top up to 1, 2, 2.5 or 5 × 10ⁿ so the 4 grid lines land on round numbers. */
export function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}
