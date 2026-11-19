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
  /** Optional range drawn as a whisker over the bar (e.g. a forecast's low–high). */
  low?: number;
  high?: number;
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
  labelEvery = 1,
  line,
  targets,
  ariaLabel,
}: {
  bars: BarDatum[];
  width?: number;
  height?: number;
  color?: string;
  reference?: { value: number; label: string };
  unit?: string;
  labelSize?: number;
  /** Show every n-th x label (dense series). */
  labelEvery?: number;
  /** Optional line over the bars, one value per bar (null = gap), e.g. a moving average. */
  line?: (number | null)[];
  /** Optional target per bar (null = none), drawn as a short mark across the bar. */
  targets?: (number | null)[];
  ariaLabel: string;
}) {
  const left = 44;
  const top = 10;
  const bottom = 20;
  const peak = Math.max(
    ...bars.map((b) => Math.max(b.value + (b.scrap ?? 0), b.high ?? 0)),
    ...(line ?? []).map((v) => v ?? 0),
    ...(targets ?? []).map((v) => v ?? 0),
    reference?.value ?? 0,
  );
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
            {b.value > 0 && b.low === undefined && (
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
            {b.low !== undefined && b.high !== undefined && (
              <RangeMark
                cx={x + barW / 2}
                w={Math.min(barW, 30)}
                yLow={y(b.low)}
                yHigh={y(b.high)}
                yValue={y(b.value)}
                color={color}
              />
            )}
            {targets?.[i] != null && (
              <g pointerEvents="none">
                <line
                  x1={x - 2}
                  x2={x + barW + 2}
                  y1={y(targets[i]!)}
                  y2={y(targets[i]!)}
                  stroke="#ffffff"
                  strokeWidth={5}
                  strokeLinecap="round"
                />
                <line
                  x1={x - 2}
                  x2={x + barW + 2}
                  y1={y(targets[i]!)}
                  y2={y(targets[i]!)}
                  stroke={INK}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              </g>
            )}
            {i % labelEvery === 0 && (
              <text
                x={x + barW / 2}
                y={height - 5}
                textAnchor="middle"
                fontSize={labelSize}
                fill={INK}
              >
                {b.label}
              </text>
            )}
          </g>
        );
      })}
      {line && (
        <SmoothLine
          points={line.flatMap((v, i) =>
            v === null ? [] : [{ x: left + i * step + step / 2, y: y(v) }],
          )}
        />
      )}
      {reference && (
        <ReferenceLine x1={left} x2={width} y={y(reference.value)} label={reference.label} />
      )}
      <line x1={left} x2={width} y1={y(0)} y2={y(0)} stroke={INK} strokeWidth={1} />
    </svg>
  );
}

/**
 * A forecast: a soft capsule for the likely range (low–high) and a dot for the expected value,
 * ringed with the surface color so it reads over the band.
 */
function RangeMark(props: {
  cx: number;
  w: number;
  yLow: number;
  yHigh: number;
  yValue: number;
  color: string;
}) {
  const { cx, w, yLow, yHigh, yValue, color } = props;
  const h = Math.max(w, yLow - yHigh);
  const top = (yLow + yHigh) / 2 - h / 2;
  return (
    <g pointerEvents="none">
      <rect x={cx - w / 2} y={top} width={w} height={h} rx={w / 2} fill={color} opacity={0.28} />
      <circle cx={cx} cy={yValue} r={7} fill={color} stroke="#ffffff" strokeWidth={2.5} />
    </g>
  );
}

/** Target / reference: a calm dashed rule with its label in a small tag at the right end. */
function ReferenceLine({ x1, x2, y, label }: { x1: number; x2: number; y: number; label: string }) {
  const w = label.length * 6.4 + 14;
  const tagY = Math.max(0, y - 20);
  return (
    <g pointerEvents="none">
      <line x1={x1} x2={x2} y1={y} y2={y} stroke="#ffffff" strokeWidth={4} opacity={0.8} />
      <line x1={x1} x2={x2} y1={y} y2={y} stroke={INK} strokeWidth={1.5} strokeDasharray="5 4" />
      <rect x={x2 - w} y={tagY} width={w} height={17} rx={8.5} fill={INK} />
      <text
        x={x2 - w / 2}
        y={tagY + 12}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        fill="#ffffff"
      >
        {label}
      </text>
    </g>
  );
}

const LINE = "#0b3d7a"; // darker step of the shots blue: reads over the bars without competing

/**
 * Trend line drawn as a smooth monotone curve (no overshoot past the data), with a white halo so
 * it separates cleanly from the bars underneath.
 */
function SmoothLine({ points }: { points: { x: number; y: number }[] }) {
  if (points.length < 2) return null;
  const d = monotonePath(points);
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      <path d={d} stroke="#ffffff" strokeWidth={5} opacity={0.9} />
      <path d={d} stroke={LINE} strokeWidth={2.5} />
    </g>
  );
}

/** Monotone cubic interpolation (Fritsch–Carlson) as an SVG path. */
function monotonePath(p: { x: number; y: number }[]): string {
  const n = p.length;
  const dx = p.slice(1).map((q, i) => q.x - p[i].x);
  const slope = p.slice(1).map((q, i) => (q.y - p[i].y) / (dx[i] || 1));
  const m = p.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    return slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / slope[i];
    const b = m[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * slope[i];
      m[i + 1] = t * b * slope[i];
    }
  }
  let d = `M${p[0].x},${p[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${p[i].x + h},${p[i].y + m[i] * h} ${p[i + 1].x - h},${p[i + 1].y - m[i + 1] * h} ${p[i + 1].x},${p[i + 1].y}`;
  }
  return d;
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

/** 24 h clock label (1…24) of the hour `ago` hours before `hour`. */
export function hourLabel(hour: number, ago: number): string {
  const h = (((hour - ago) % 24) + 24) % 24;
  return String(h === 0 ? 24 : h); // 24-hour clock, the plant's 1…24 (midnight = 24)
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

export type PlanVsActualDatum = {
  label: string;
  expected: number;
  low: number;
  high: number;
  /** null = no actual (future day or no data). */
  actual: number | null;
  /** The day in progress: its bar is drawn lighter (not final yet). */
  partial?: boolean;
  /** Short note under the label, e.g. "+5 %" (colored by sign) or "sin datos". */
  note?: { text: string; tone?: "up" | "down" | "muted" };
  title: string;
};

/** Darker step of the shots blue for what really happened, next to the forecast's lighter blue. */
export const ACTUAL = "#0b3d7a";

/**
 * Plan vs actual per day, overlaid in one column: a wide solid bar with what really happened and,
 * on top of it, the forecast (outlined band low–high with a dot at the expected value), so it
 * reads at a glance whether the bar reached the dot.
 */
export function PlanVsActualChart({
  data,
  width = 420,
  height = 230,
  ariaLabel,
}: {
  data: PlanVsActualDatum[];
  width?: number;
  height?: number;
  ariaLabel: string;
}) {
  const left = 44;
  const top = 10;
  const bottom = 34;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.high, d.actual ?? 0))));
  const plotH = height - bottom - top;
  const step = (width - left) / Math.max(1, data.length);
  const barW = Math.min(40, step * 0.62);
  const bandW = Math.min(18, barW * 0.5);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const toneColor = { up: "#0f6b2f", down: "#b3121b", muted: MUTED } as const;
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
          </text>
        </g>
      ))}
      {data.map((d, i) => {
        const cx = left + i * step + step / 2;
        return (
          <g key={i}>
            <title>{d.title}</title>
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {d.actual !== null && d.actual > 0 && (
              <g opacity={d.partial ? 0.45 : 1}>
                <Bar x={cx - barW / 2} w={barW} y0={y(0)} y1={y(d.actual)} color={ACTUAL} rounded />
              </g>
            )}
            <ForecastMark
              cx={cx}
              w={bandW}
              yLow={y(d.low)}
              yHigh={y(d.high)}
              yValue={y(d.expected)}
            />
            <text x={cx} y={height - 19} textAnchor="middle" fontSize={11} fill={INK}>
              {d.label}
            </text>
            {d.note && (
              <text
                x={cx}
                y={height - 5}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill={toneColor[d.note.tone ?? "muted"]}
              >
                {d.note.text}
              </text>
            )}
          </g>
        );
      })}
      <line x1={left} x2={width} y1={y(0)} y2={y(0)} stroke={INK} strokeWidth={1} />
    </svg>
  );
}

/** The forecast drawn over a bar: band with an outline (so it shows over the dark bar too) + dot. */
function ForecastMark(props: {
  cx: number;
  w: number;
  yLow: number;
  yHigh: number;
  yValue: number;
}) {
  const { cx, w, yLow, yHigh, yValue } = props;
  const h = Math.max(w, yLow - yHigh);
  const top = (yLow + yHigh) / 2 - h / 2;
  return (
    <g pointerEvents="none">
      <rect
        x={cx - w / 2}
        y={top}
        width={w}
        height={h}
        rx={w / 2}
        fill="#cfe4fb"
        fillOpacity={0.55}
        stroke={GOOD}
        strokeWidth={1.5}
      />
      <circle cx={cx} cy={yValue} r={7} fill={GOOD} stroke="#ffffff" strokeWidth={2.5} />
    </g>
  );
}
