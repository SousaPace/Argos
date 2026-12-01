"use client";

import { Download, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart, GOOD, SCRAP, dayLabel, hourLabel } from "@/ui/charts";
import { formatQty, formatTime } from "@/ui/format";
import { GoalProgress } from "@/ui/goal-progress";
import {
  Banner,
  KpiCard,
  LiveIndicator,
  PageHeader,
  Panel,
  StatusSwatch,
  segItem,
  segmented,
  table,
} from "@/ui/kit";
import { CHART, STATUS } from "@/ui/tokens";
import {
  activity,
  atStandard,
  dayElapsed,
  elapsedLabel,
  pctLabel,
  performancePct,
  readMinute,
  share,
  shiftElapsed,
  type Activity,
} from "@/insights/production";
import { dailyTarget, production, type RunningMachine } from "@/symphony/production";
import { shiftCounts, shiftHours, shiftLabel, shiftTarget } from "@/symphony/shifts";
import { STATUS_CODES, modeName, statusStyle, type MachineFeed } from "@/symphony/status";

/**
 * Plant production at a glance, from the die cast monitoring service (read-only). Everything is in
 * shots: the feed has no cavities per die, so pieces cannot be computed (shown as DATA GAP).
 * Fits one screen, refreshes itself.
 */
const REFRESH_MS = 15_000;

/**
 * Freshness rule (technical, not a business rule): the board is "al día" while a new server read
 * (`readAt`, one per refresh) has reached this browser within two refresh cycles plus one check
 * interval. A failed refresh leaves the old page in place, so the indicator turns amber instead of
 * claiming live data. Measured on the browser's clock only, so server/client clock skew can't
 * flip it.
 */
const FRESH_CHECK_MS = 5_000;
const STALE_MS = 2 * REFRESH_MS + FRESH_CHECK_MS;

/** Excel download: report + forecast over this range, plus all the saved real data in it. */
const EXPORT_RANGES = [
  ["30", "30 días"],
  ["90", "90 días"],
  ["365", "1 año"],
  ["todo", "Todo"],
] as const;

/**
 * Per-machine performance: at or above the standard in Argos Blue (as real production), under it in
 * blue-gray (CHART.below: under the standard is not a fault, so never red). Legend in the panel.
 */
const PERF_AT = CHART.actual;
const PERF_BELOW = CHART.below;

/** True while server reads keep arriving (see STALE_MS). */
function useFresh(readAt: string): boolean {
  const seenAt = useRef(0);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    seenAt.current = Date.now();
  }, [readAt]);
  useEffect(() => {
    const t = setInterval(() => setStale(Date.now() - seenAt.current > STALE_MS), FRESH_CHECK_MS);
    return () => clearInterval(t);
  }, []);
  return !stale;
}

/** HH:MM:SS of the server read, in the plant's time zone. */
function readTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function ProductionView({
  feed,
  timeZone,
  readAt,
}: {
  feed: MachineFeed | null;
  timeZone: string;
  readAt: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);
  const fresh = useFresh(readAt);

  const header = (
    <PageHeader
      title="Producción"
      subtitle={
        <>
          Monitoreo operativo de planta · historial, tendencias y pronósticos en{" "}
          <Link href="/estadisticas" className="font-semibold text-accent hover:underline">
            Estadísticas
          </Link>
        </>
      }
      right={
        <>
          <LiveIndicator fresh={fresh && feed !== null}>
            <span className="tabular">
              {feed === null ? "Sin conexión" : fresh ? "En vivo" : "Desactualizado"} · lectura {readTime(readAt, timeZone)} · cada
              15 s
            </span>
          </LiveIndicator>
          <span className="inline-flex items-center gap-1 text-xs text-ink-3">
            <Download size={14} aria-hidden />
            Exportar datos reales + reporte:
          </span>
          <div className={segmented}>
            {EXPORT_RANGES.map(([value, label]) => (
              <a key={value} href={`/api/export?rango=${value}`} className={segItem(false)}>
                {label}
              </a>
            ))}
          </div>
        </>
      }
    />
  );

  if (!feed) {
    return (
      <div className="flex flex-col gap-2">
        {header}
        <Banner tone="critical">
          <span className="font-semibold">
            Sin conexión con la pantalla de máquinas (DCM): no hay datos de producción.
          </span>
        </Banner>
      </div>
    );
  }

  const p = production(feed);
  const shifts = shiftCounts(feed.plant.hourlyShots, feed.plant.hourlyScrap, feed.hour);
  const target = dailyTarget(feed);
  // Shift target: Σ standard/h of the machines running today × hours of the shift (plant rule).
  const shiftGoal = shiftTarget(target.target / 24, shifts.current.shift);
  const pastHour = p.running.reduce(
    (a, r) => ({ ok: a.ok + r.machine.detail.ok, total: a.total + r.shotsLastHour }),
    { ok: 0, total: 0 },
  );
  const pct = (n: number, d: number) => pctLabel(share(n, d));
  const act = activity(feed.machines);

  // Time elapsed in the production day and the shift: the feed's hour, plus the minutes of this
  // server read when it falls in that same hour (else hour granularity, said in the label).
  const minute = readMinute(readAt, timeZone, feed.hour);
  const day = dayElapsed(feed.hour, minute);
  const shift = shiftElapsed(shifts.current.shift, feed.hour, minute);
  const dayElapsedText = elapsedLabel(day, "día", feed.hour, minute);
  const shiftElapsedText = elapsedLabel(shift, "turno", feed.hour, minute);

  const noStandard = target.withoutStandard.length
    ? `${target.withoutStandard.length} sin estándar (fuera de la meta): ${target.withoutStandard.map((m) => m.name).join(", ")}`
    : "";
  // Why the target may be 0: nobody ran since 6:00, or none of those that ran has a standard.
  const noTarget =
    target.running.length === 0
      ? "ninguna máquina ha disparado desde las 6:00"
      : "ninguna máquina que disparó desde las 6:00 tiene estándar";
  // Short on the card (the reason the target moves), the full basis in the block's tooltip.
  const dynamicNote = "Meta dinámica: cambia con las máquinas que corren (no es fija)";
  const dynamicBasis = `Σ estándar/h de las máquinas que han disparado desde las 6:00 × 24 h (día) o × ${shiftHours(shifts.current.shift)} h (turno)`;
  const dayDetail = `${target.running.length} corriendo × estándar × 24 h`;
  const shiftDetail = `anterior ${formatQty(shifts.last.total)}`;
  const scrapShare = share(p.scrapToday, p.shotsToday);

  return (
    // Header h-14 + main p-2 = 4.5rem: the board fills the rest exactly, no page scroll. The chart
    // rows are minmax(0, 1fr) so a tall child (the running table, an SVG) can't grow its row past
    // the screen: long content scrolls inside its panel.
    <div className="grid h-[calc(100dvh-4.5rem)] min-h-[34rem] grid-rows-[auto_auto_minmax(0,1fr)_minmax(0,1fr)] gap-2">
      {header}
      {/* 4 primary KPIs first and larger, then the goals, then the compact secondary ones */}
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6 xl:grid-cols-[repeat(4,minmax(0,1.1fr))_minmax(0,2.5fr)_repeat(3,minmax(0,1fr))]">
        <Kpi
          label="Disparos hoy"
          value={formatQty(p.shotsToday)}
          sub={`desde 00:00 · ayer ${formatQty(p.shotsYesterday)}`}
        />
        <Kpi
          label="Scrap hoy"
          value={pctLabel(scrapShare)}
          sub={`${formatQty(p.scrapToday)} disparos · desde 00:00 · según Symphony`}
          critical={p.scrapToday > 0}
        />
        <Kpi
          label="Máquinas corriendo"
          value={`${p.running.length} / ${p.machineCount}`}
          sub="con disparos en la última hora"
        />
        <Kpi
          label="Desempeño"
          // no running machine = no average (never a 0 % standing in for it)
          value={p.running.length ? `${Math.round(p.runningAvgPerformance)} %` : "—"}
          sub={`${p.running.length ? "máquinas corriendo" : "ninguna máquina corriendo"} · prom. Symphony ${Math.round(feed.plant.avgPerformance)} %`}
        />
        <div
          className="col-span-3 flex min-w-0 flex-col justify-center gap-1 rounded-card border border-line bg-panel px-3 py-1.5 shadow-card md:col-span-2 xl:col-span-1"
          title={[
            `Meta del día (6:00–6:00): ${formatQty(target.shots)} ${target.target > 0 ? `de ${formatQty(Math.round(target.target))} disparos (${pct(target.shots, target.target)})` : `disparos · sin meta: ${noTarget}`} · ${dayDetail} · ${dayElapsedText}`,
            `Este turno (${shiftLabel(shifts.current.shift)}): ${formatQty(shifts.current.total)} ${shiftGoal > 0 ? `de ${formatQty(Math.round(shiftGoal))} disparos (${pct(shifts.current.total, shiftGoal)})` : `disparos · sin meta: ${noTarget}`} · ${shiftDetail} · ${shiftElapsedText}`,
            noStandard,
            `${dynamicNote}: ${dynamicBasis}. La marca vertical sobre la barra es el tiempo transcurrido del periodo, no una meta.`,
          ]
            .filter(Boolean)
            .join("\n")}
        >
          <GoalProgress
            label="Meta del día"
            period="6:00–6:00"
            done={target.shots}
            target={target.target}
            unit="disparos"
            noTarget={noTarget}
            elapsed={day ? { fraction: day.fraction, label: dayElapsedText } : undefined}
            detail={dayDetail}
          />
          <GoalProgress
            label="Este turno"
            period={shiftLabel(shifts.current.shift)}
            done={shifts.current.total}
            target={shiftGoal}
            unit="disparos"
            noTarget={noTarget}
            elapsed={shift ? { fraction: shift.fraction, label: shiftElapsedText } : undefined}
            detail={shiftDetail}
          />
          {noStandard && (
            <p className="truncate text-[11px] leading-snug font-semibold text-warn">{noStandard}</p>
          )}
          <p className="truncate text-[11px] leading-snug text-ink-3">{dynamicNote}</p>
        </div>
        <Kpi
          size="md"
          label="Moldes corriendo"
          value={String(p.dies.length)}
          sub={`${p.parts.length} números de parte distintos`}
        />
        <Kpi
          size="md"
          label="Calidad última hora"
          value={pct(pastHour.ok, pastHour.total)}
          sub={`OK ${formatQty(pastHour.ok)} de ${formatQty(pastHour.total)} · OEE Symphony ${Math.round(feed.plant.avgOee)} %`}
        />
        {/* DATA GAP: never a 0 or an estimate in place of the missing cavities per die */}
        <KpiCard
          tone="gap"
          size="md"
          icon={TriangleAlert}
          label="Piezas hoy"
          // smaller than the other values so the words fit the narrow card at 1280–1366 px; same
          // line height as the row (never a number standing in for the missing data)
          value={<span className="text-[15px] leading-[25px]">DATA GAP</span>}
          detail="falta: cavidades por molde (piezas por disparo)"
          title="Piezas hoy: DATA GAP — falta: cavidades por molde (piezas por disparo)"
        />
      </div>

      <div className="grid min-h-0 grid-cols-[4fr_3fr_3fr] grid-rows-[minmax(0,1fr)] gap-2">
        <ChartPanel title="Disparos por hora · planta (últimas 24 h)" legend={<ShotsLegend />}>
          <BarChart
            ariaLabel="Disparos por hora de la planta"
            width={760}
            labelSize={10}
            bars={feed.plant.hourlyShots
              .map((total, ago) => {
                const scrap = feed.plant.hourlyScrap[ago] ?? 0;
                const label = hourLabel(feed.hour, ago);
                return {
                  label,
                  value: total - scrap,
                  scrap,
                  title: `${label} h (${ago === 0 ? "hora actual" : `hace ${ago} h`}): ${formatQty(total)} disparos · ${formatQty(total - scrap)} buenos · ${formatQty(scrap)} scrap (${pct(scrap, total)})`,
                };
              })
              .reverse()}
          />
        </ChartPanel>
        <ChartPanel title="Disparos por día · planta (últimos 10)" legend={<ShotsLegend />}>
          <BarChart
            ariaLabel="Disparos por día de la planta"
            width={460}
            labelSize={11}
            bars={feed.plant.dailyShots
              .map((total, ago) => {
                const scrap = feed.plant.dailyScrap[ago] ?? 0;
                const label = dayLabel(ago, timeZone);
                return {
                  label,
                  value: total - scrap,
                  scrap,
                  title: `${label} (${ago === 0 ? "hoy, hasta ahora" : `hace ${ago} d`}): ${formatQty(total)} disparos · ${formatQty(total - scrap)} buenos · ${formatQty(scrap)} scrap (${pct(scrap, total)})`,
                };
              })
              .reverse()}
          />
        </ChartPanel>
        <ChartPanel title="Estado, actividad y modo de máquinas" bodyClassName="min-h-0 relative overflow-auto px-3 pb-2">
          <StatusBreakdown
            rows={STATUS_CODES.map((code) => ({ code, n: p.statusCounts.get(code) ?? 0 }))}
            modes={[3, 2, 1, 0].map((mode) => ({ mode, n: p.modeCounts.get(mode) ?? 0 }))}
            activity={act}
            total={p.machineCount}
          />
        </ChartPanel>
      </div>

      <div className="grid min-h-0 grid-cols-[1fr_1fr] grid-rows-[minmax(0,1fr)] gap-2">
        <ChartPanel
          title="Desempeño por máquina · última hora (disparos reales ÷ estándar)"
          legend={<PerformanceLegend />}
        >
          <BarChart
            ariaLabel="Desempeño por máquina en la última hora"
            width={640}
            color={PERF_BELOW}
            unit="%"
            labelSize={11}
            reference={{ value: 100, label: "estándar 100 %" }}
            bars={[...p.running]
              .filter((r) => r.machine.detail.standardPerHour > 0 && performancePct(r.machine.perf) !== null)
              .sort((a, b) => b.machine.perf - a.machine.perf)
              .map((r) => {
                const value = performancePct(r.machine.perf)!;
                const at = atStandard(r.machine.perf);
                return {
                  label: r.machine.name.replace(/^DCM\s*/, ""),
                  value,
                  color: at ? PERF_AT : PERF_BELOW,
                  title: `${r.machine.name}: ${value} % (${at ? "≥" : "<"} estándar) · ${formatQty(r.shotsLastHour)} disparos de ${formatQty(r.machine.detail.standardPerHour)} estándar/h · ${r.machine.partName ?? "sin parte"}`,
                };
              })}
          />
        </ChartPanel>
        <ChartPanel title={`Qué está corriendo (${p.running.length} máquinas)`} flush>
          <RunningTable rows={p.running} timeZone={timeZone} />
        </ChartPanel>
      </div>
    </div>
  );
}

/** KpiCard with the board's text: full context on hover since the card clamps it to two lines. */
function Kpi({
  label,
  value,
  sub,
  critical,
  size = "lg",
}: {
  label: string;
  value: string;
  sub: string;
  critical?: boolean;
  /** lg = primary KPI, md = compact secondary one. */
  size?: "lg" | "md";
}) {
  return (
    <KpiCard
      label={label}
      value={value}
      detail={sub}
      size={size}
      title={`${label}: ${value} — ${sub}`}
      tone={critical ? "critical" : "default"}
    />
  );
}

/** Kit Panel tuned for the board: one-line title, legend on the right, tight body. */
function ChartPanel({
  title,
  legend,
  flush,
  bodyClassName,
  children,
}: {
  title: string;
  legend?: ReactNode;
  /** Body edge to edge (tables): the table draws its own padding and dividers. */
  flush?: boolean;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <Panel
      title={<span className="block truncate" title={title}>{title}</span>}
      actions={legend}
      className="min-w-0 overflow-hidden"
      bodyClassName={bodyClassName ?? (flush ? "min-h-0 relative overflow-auto" : "px-3 pb-2")}
    >
      {children}
    </Panel>
  );
}

/** Same legend for both shot charts: good (Argos Blue) and scrap (red), as drawn. */
function ShotsLegend() {
  return (
    <>
      <StatusSwatch color={GOOD} label="Buenos" />
      <StatusSwatch color={SCRAP} label="Scrap" />
    </>
  );
}

/** Per-machine performance classes, as drawn (the dashed line is the 100 % standard). */
function PerformanceLegend() {
  return (
    <>
      <StatusSwatch color={PERF_AT} label="≥ estándar" />
      <StatusSwatch color={PERF_BELOW} label="< estándar" />
    </>
  );
}

const sectionHeading = "mb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase";

/**
 * Counts per status (the DCM screen's states, always with the label), the activity partition (shots
 * in the past hour) and per mode. Three separate readings of the same machines: a state is not a
 * mode, and neither says whether the machine is shooting.
 */
function StatusBreakdown({
  rows,
  modes,
  activity: a,
  total,
}: {
  rows: { code: number; n: number }[];
  modes: { mode: number; n: number }[];
  activity: Activity;
  total: number;
}) {
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 xl:grid-cols-2">
        <MeterList
          heading="Estado"
          items={rows.map(({ code, n }) => {
            const s = statusStyle(code);
            return { key: code, label: s.label, color: s.color, n };
          })}
          total={total}
        />
        <div className="flex flex-col gap-2">
          <div>
            <h3 className={sectionHeading}>Actividad · última hora</h3>
            <ul className="flex flex-col gap-0.5">
              <CountRow
                label="Con disparos"
                n={a.withShots}
                dot={<Dot color={STATUS.running.color} />}
                title="Al menos 1 disparo en la última hora (= corriendo)"
              />
              <CountRow
                label="Sin disparos"
                n={a.withoutShots}
                dot={<span aria-hidden className="h-2 w-2 shrink-0 rounded-full border border-ink-3" />}
                title="Ningún disparo en la última hora, en cualquier estado"
              />
              <CountRow
                label="de ellas Offline"
                n={a.withoutShotsOffline}
                dot={<Dot color={STATUS.offline.color} />}
                indent
              />
              {a.withShotsOffline > 0 && (
                <CountRow
                  label="Offline con disparos"
                  n={a.withShotsOffline}
                  dot={<Dot color={STATUS.offline.color} />}
                  title="En Offline ahora, pero disparó en la última hora"
                />
              )}
            </ul>
          </div>
          <div className="border-t border-line pt-1.5">
            <h3 className={sectionHeading}>Modo</h3>
            {/* modes carry no state meaning (neutral gray) */}
            {/* one column until the panel is wide: "Semi-Auto" / "Pumps Off" never cut */}
            <ul className="grid grid-cols-1 gap-x-3 gap-y-0.5 2xl:grid-cols-2">
              {modes.map(({ mode, n }) => (
                <CountRow key={mode} label={modeName(mode)} n={n} dot={<Dot color={CHART.historical} />} />
              ))}
            </ul>
          </div>
        </div>
      </div>
      <p className="border-t border-line pt-1.5 text-[11px] leading-snug text-ink-3">
        Con + sin disparos = las {a.total} máquinas de Symphony. Offline ≠ sin disparar: una máquina en
        OK, Process o Fault también puede estar sin disparar.
      </p>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;
}

/** "● label ...... n" in one line. */
function CountRow({
  label,
  n,
  dot,
  indent,
  title,
}: {
  label: string;
  n: number;
  dot: ReactNode;
  indent?: boolean;
  title?: string;
}) {
  return (
    <li className={`flex items-center gap-1.5 text-ink ${indent ? "pl-3.5" : ""}`} title={title}>
      {dot}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="tabular font-semibold">{n}</span>
    </li>
  );
}

/** "● OK ████ 16": dot + label, a 6px bar on a light track, the count. */
function MeterList({
  heading,
  items,
  total,
}: {
  heading: string;
  items: { key: number; label: string; color: string; n: number }[];
  total: number;
}) {
  return (
    <div>
      <h3 className={sectionHeading}>{heading}</h3>
      <ul className="flex flex-col gap-0.5">
        {items.map(({ key, label, color, n }) => (
          <li key={key} className="grid grid-cols-[4.75rem_1fr_1.75rem] items-center gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-ink">
              <Dot color={color} />
              <span className="truncate">{label}</span>
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <span
                className="block h-full rounded-full"
                style={{ width: `${total ? (n / total) * 100 : 0}%`, background: color }}
              />
            </span>
            <span className="tabular text-right font-semibold text-ink">{n}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RunningTable({ rows, timeZone }: { rows: RunningMachine[]; timeZone: string }) {
  const sorted = [...rows].sort(
    (a, b) => Number(/\d+/.exec(a.machine.name)?.[0]) - Number(/\d+/.exec(b.machine.name)?.[0]),
  );
  return (
    <table className={`${table.table} table-fixed`}>
      <thead className={table.thead}>
        <tr>
          <th className={`${table.th} w-16`}>Máquina</th>
          <th className={`${table.th} w-24`}>Molde</th>
          <th className={`${table.th} w-32`}>Nº de parte</th>
          <th className={table.th}>Parte</th>
          <th className={`${table.thNum} w-16`} title="Disparos desde 00:00">
            Hoy
          </th>
          <th className={`${table.thNum} w-16`} title="Desempeño última hora (disparos ÷ estándar)">
            Desemp.
          </th>
          <th className={`${table.thNum} w-14`} title="Último disparo">
            Último
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => {
          const s = statusStyle(r.machine.status);
          return (
            <tr key={r.machine.ser} className={table.tr}>
              <td className={`${table.td} font-semibold`}>
                <span className="inline-flex items-center gap-1.5" title={s.label}>
                  <Dot color={s.color} />
                  <span className="sr-only">{s.label}:</span>
                  {r.machine.name.replace(/^DCM\s*/, "")}
                </span>
              </td>
              <td
                className={`${table.td} ${table.mono} truncate`}
                title={r.machine.detail.dieId ?? undefined}
              >
                {r.machine.detail.dieId ?? "—"}
              </td>
              <td className={`${table.td} ${table.mono} truncate`} title={r.machine.part ?? undefined}>
                {r.machine.part ?? "—"}
              </td>
              <td className={`${table.td} truncate`} title={r.machine.partName ?? undefined}>
                {r.machine.partName ?? "—"}
              </td>
              <td className={`${table.tdNum} font-semibold`}>{formatQty(r.shotsToday)}</td>
              <td className={table.tdNum}>
                {r.machine.detail.standardPerHour > 0
                  ? pctLabel(Number.isFinite(r.machine.perf) ? r.machine.perf : null)
                  : "—"}
              </td>
              <td className={`${table.tdNum} ${table.mono} text-ink-3`}>
                {r.machine.lastShot ? formatTime(r.machine.lastShot, timeZone) : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
