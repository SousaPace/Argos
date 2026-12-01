"use client";

import { CircleAlert, Download, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { SHIFT_LENGTHS, WEEKDAYS, addDays, weekday, weekdayPlural } from "@/history/analytics";
import type { Statistics } from "@/history/statistics";
import {
  collectorFreshness,
  formatStamp,
  shiftPace,
  statisticsInsights,
} from "@/insights/statistics";
import { BarChart, PlanVsActualChart } from "@/ui/charts";
import { formatQty } from "@/ui/format";
import { KpiCard, LiveIndicator, Panel, btnPrimary, segItem, segmented, table } from "@/ui/kit";
import { CHART } from "@/ui/tokens";
import { OperationalInsights } from "./operational-insights";

/**
 * Statistics (what happened), analytics (patterns) and projections (what is likely next) from the
 * saved history. Every projection states its method; the day's target (plant rule, Σ standard/h × 24,
 * saved by the collector) is only compared while its readings are fresh. One screen.
 */
const REFRESH_MS = 60_000;
const RANGES = [
  ["30", "30 días"],
  ["90", "90 días"],
  ["365", "1 año"],
  ["todo", "Todo"],
] as const;
const SHIFT_HOURS = ["6:00–14:30", "14:30–22:30", "22:30–6:00"];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const pctText = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)} %`;
const shortDay = (day: string) =>
  new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
/** "2 sep – 30 nov 2026" (the year once when both ends share it). */
const rangeText = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4)
    ? `${shortDay(from)} – ${shortDay(to)} ${to.slice(0, 4)}`
    : `${shortDay(from)} ${from.slice(0, 4)} – ${shortDay(to)} ${to.slice(0, 4)}`;

/** Detail of a projection KPI while the collector is stale: it is computed without new readings. */
const STALE_NOTE = "sin lecturas recientes del recolector";
function Unreliable() {
  return <span className="font-semibold text-warn">{STALE_NOTE}</span>;
}

export function StatisticsView({
  stats: s,
  range,
  readAt,
  timeZone,
}: {
  stats: Statistics;
  range: string;
  /** When the server read the history (ISO): the collector's freshness is measured against it. */
  readAt: string;
  timeZone: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  const t = s.totals;
  const health = s.health.find((h) => h.job === "estado");
  const collector = collectorFreshness(health, readAt);
  const stamp = collector.lastOk ? formatStamp(collector.lastOk, readAt, timeZone) : null;
  // Projections of the day in progress are made from the collector's readings.
  const stale = !collector.fresh;
  const insights = statisticsInsights(s, collector, readAt, timeZone);
  return (
    // 3.5rem navigation bar + the main's 0.5rem padding top and bottom; the floor keeps the
    // board readable on a very short window (1280×720 fits above it).
    <div className="grid h-[calc(100dvh-4.5rem)] min-h-[36rem] grid-rows-[auto_auto_minmax(0,1fr)] gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-lg font-semibold text-ink">Estadísticas</h1>
        <nav className={segmented} aria-label="Periodo">
          {RANGES.map(([value, label]) => (
            <Link
              key={value}
              href={`/estadisticas?rango=${value}`}
              aria-current={value === range ? "page" : undefined}
              className={segItem(value === range)}
            >
              {label}
            </Link>
          ))}
        </nav>
        <span className="text-xs text-ink-3">
          <span className="tabular" title={`${s.range.from} a ${s.range.to}`}>
            {rangeText(s.range.from, s.range.to)}
          </span>{" "}
          · día de producción 6:00–6:00 · disparos (no piezas)
        </span>
        <span className="ml-auto flex items-center gap-3">
          {collector.lastError ? (
            <span
              className="inline-flex max-w-[22rem] items-center gap-1 text-xs text-hold"
              title={`Recolector: ${collector.lastError}${stamp ? ` · última lectura ${stamp}` : ""}`}
            >
              <CircleAlert size={14} aria-hidden className="shrink-0" />
              <span className="truncate">
                {/* stale + error: say since when first, the error text may be cut */}
                {collector.fresh
                  ? "Recolector"
                  : stamp
                    ? `Recolector sin datos desde ${stamp}`
                    : "Recolector sin datos"}
                : {collector.lastError}
              </span>
            </span>
          ) : (
            <LiveIndicator fresh={collector.fresh}>
              {!stamp
                ? "Recolector sin datos"
                : collector.fresh
                  ? `Recolector al día · ${stamp}`
                  : `Recolector sin datos desde ${stamp}`}
            </LiveIndicator>
          )}
          <a href={`/api/export?rango=${range}`} className={btnPrimary}>
            <Download size={16} aria-hidden />
            Exportar Excel con reporte
          </a>
        </span>
      </div>

      <div className="grid grid-cols-7 gap-2">
        <KpiCard
          size="md"
          label="Disparos en el periodo"
          value={formatQty(t.shots)}
          detail={`${formatQty(Math.round(t.avgPerDay))} por día en promedio`}
        />
        <KpiCard
          size="md"
          label="Tendencia"
          icon={s.trendPer30 >= 0 ? TrendingUp : TrendingDown}
          value={`${s.trendPer30 >= 0 ? "+" : ""}${formatQty(Math.round(s.trendPer30))}/día`}
          detail={`cada 30 días · últ. 28 d ${s.change28 === null ? "—" : pctText(s.change28)} vs 28 previos`}
        />
        <KpiCard
          size="md"
          label="Horas de paro"
          value={formatQty(Math.round(t.stopS / 3600))}
          detail={`${formatQty(t.stops)} paros · suma de todas las máquinas`}
        />
        <TodayKpi s={s} stale={stale} />
        <MonthKpi s={s} stale={stale} />
        <TargetKpi s={s} stale={stale} />
        <WeekKpi s={s} stale={stale} />
      </div>

      <div className="grid min-h-0 grid-cols-[minmax(0,8fr)_minmax(0,3fr)] gap-2">
        {/* The bottom row gets a little more height: its panels are lists and notes, the top
            row's charts scale. */}
        <div className="grid min-h-0 grid-rows-[minmax(0,1fr)_minmax(0,1.15fr)] gap-2">
          <div className="grid min-h-0 grid-cols-[minmax(0,5fr)_minmax(0,3fr)] gap-2">
            <DailyChart s={s} />
            <Panel dense title="Día de la semana" subtitle="promedio de disparos">
              <BarChart
                ariaLabel="Promedio por día de la semana"
                width={420}
                labelSize={12}
                bars={WEEK_ORDER.map((w) => {
                  const d = s.weekdays[w];
                  return {
                    label: WEEKDAYS[w].slice(0, 3),
                    value: Math.round(d.mean),
                    // a weekday without days in the range has no average (no bar), not a 0
                    title: d.days
                      ? `${WEEKDAYS[w]}: ${formatQty(Math.round(d.mean))} en promedio · desviación ${formatQty(Math.round(d.sd))} · ${d.days} días`
                      : `${WEEKDAYS[w]}: sin días con datos en el periodo`,
                  };
                })}
              />
            </Panel>
          </div>
          <div className="grid min-h-0 grid-cols-3 gap-2">
            <Panel dense title="Máquinas por volumen" subtitle="disparos en el periodo">
              <BarChart
                ariaLabel="Disparos por máquina"
                width={340}
                labelSize={11}
                bars={s.machines.slice(0, 20).map((m) => ({
                  label: m.name.replace(/^DCM\s*/, ""),
                  value: m.shots,
                  title: `${m.name}: ${formatQty(m.shots)} disparos (${t.shots ? ((m.shots / t.shots) * 100).toFixed(1) : 0} %) · ${m.activeDays} días activos · ${formatQty(Math.round(m.stopS / 3600))} h de paro`,
                }))}
              />
            </Panel>
            <WeekPlanPanel s={s} />
            <Panel dense title="Cambios por máquina" subtitle="últimos 7 días vs sus 8 semanas">
              <Changes s={s} />
            </Panel>
          </div>
        </div>
        {/* Right column: Turnos at its content height, the period summary takes the rest. */}
        <div className="flex min-h-0 flex-col gap-2">
          <Panel dense title="Turnos" subtitle="Stoppage Report de Symphony" className="shrink-0">
            <ShiftTable s={s} />
          </Panel>
          <OperationalInsights
            insights={insights}
            subtitle={`${formatQty(s.coverage.daysWithData)} de ${formatQty(s.coverage.daysInRange)} días con producción · no indica causas`}
            className="flex-1"
          />
        </div>
      </div>
    </div>
  );
}

/** Today's projected closing (shift method), against the usual same weekday. */
function TodayKpi({ s, stale }: { s: Statistics; stale: boolean }) {
  const t = s.today;
  const vsTypical = t
    ? `${t.sameWeekday.mean ? pctText(t.projected / t.sameWeekday.mean - 1) : "—"} vs ${weekdayPlural(weekday(t.day))} típicos`
    : "";
  return (
    <KpiCard
      size="md"
      tone={t ? "projection" : "default"}
      label={t ? `Hoy (${shortDay(t.day)}) cerraría en` : "Hoy"}
      value={t ? `~${formatQty(Math.round(t.projected))}` : "—"}
      detail={
        !t ? (
          "sin lecturas de hoy"
        ) : stale ? (
          <>
            <Unreliable /> · lleva {formatQty(t.shots)}
          </>
        ) : (
          `lleva ${formatQty(t.shots)} · ${vsTypical}`
        )
      }
      title={`Lo producido + promedio de cada turno restante en ese día de la semana (8 semanas).${
        t && stale
          ? ` No confiable: el recolector no ha guardado lecturas recientes (lleva ${formatQty(t.shots)} · ${vsTypical}).`
          : ""
      }`}
    />
  );
}

/** The month's closing: closed + today projected + the usual weekday for each day left. */
function MonthKpi({ s, stale }: { s: Statistics; stale: boolean }) {
  const m = s.month;
  const detail = m
    ? `${formatQty(Math.round(m.low))} – ${formatQty(Math.round(m.high))}${
        m.lastYearSameMonth ? ` · ${pctText(m.expected / m.lastYearSameMonth - 1)} vs año pasado` : ""
      }`
    : "";
  return (
    <KpiCard
      size="md"
      tone={m ? "projection" : "default"}
      label={m ? `Cierre de ${m.label}` : "Cierre del mes"}
      value={m ? `~${formatQty(Math.round(m.expected))}` : "—"}
      detail={
        m && stale ? (
          <>
            <Unreliable /> · {detail}
          </>
        ) : (
          detail
        )
      }
      title={`Cerrado + hoy proyectado + promedio de su día de la semana para cada día restante; rango ±1σ.${
        m && stale ? ` No confiable: sin lecturas recientes del recolector (${detail}).` : ""
      }`}
    />
  );
}

/**
 * This week's plan vs what really happened. The plan is made on Monday from the 8 closed weeks
 * before it, so it stays the same all week; each day's real shots are added as the days go by.
 * Next Monday a new week starts.
 */
function WeekPlanPanel({ s }: { s: Statistics }) {
  const { days, monday, baselineFrom, baselineTo } = s.weekPlan;
  const short = (day: string) => `${WEEKDAYS[weekday(day)].slice(0, 3)} ${day.slice(8)}`;
  const done = days.filter((d) => d.state === "closed" || d.state === "pending");
  const real = done.reduce((a, d) => a + (d.actual ?? 0), 0);
  const plan = done.reduce((a, d) => a + d.expected, 0);
  const diff = (actual: number, expected: number) =>
    expected > 0 ? Math.round(((actual - expected) / expected) * 100) : null;
  const total = diff(real, plan);
  return (
    <Panel
      dense
      title={`Semana ${short(monday)} – ${short(addDays(monday, 6))}`}
      subtitle="lo esperado (fijado el lunes) vs lo real"
    >
      <div className="flex h-full min-h-0 flex-col gap-1">
        <div className="min-h-0 flex-1">
          <PlanVsActualChart
            ariaLabel="Plan de la semana contra lo real"
            data={days.map((d) => {
              const pct = d.actual !== null ? diff(d.actual, d.expected) : null;
              const note =
                d.state === "today"
                  ? { text: "en curso", tone: "muted" as const }
                  : d.state === "missing"
                    ? { text: "sin datos", tone: "muted" as const }
                    : pct !== null && d.state !== "future"
                      ? {
                          text: `${pct > 0 ? "+" : ""}${pct} %`,
                          tone: pct >= 0 ? ("up" as const) : ("down" as const),
                        }
                      : undefined;
              return {
                label: short(d.day),
                expected: Math.round(d.expected),
                low: d.low,
                high: d.high,
                actual: d.actual,
                partial: d.state === "today",
                note,
                title: `${WEEKDAYS[weekday(d.day)]} ${d.day}: esperado ~${formatQty(Math.round(d.expected))} (rango ${formatQty(Math.round(d.low))} – ${formatQty(Math.round(d.high))})${
                  d.actual !== null
                    ? ` · real ${formatQty(d.actual)}${d.state === "today" ? " hasta ahora (día en curso)" : ""}`
                    : d.state === "missing"
                      ? " · sin datos de ese día"
                      : ""
                }`,
              };
            })}
          />
        </div>
        <Legend>
          <LegendKey shape="dot" label="esperado" />
          <LegendKey shape="range" label="rango probable" />
          <LegendKey shape="bar" label="real" />
          {done.length > 0 && total !== null && (
            <span className="tabular font-semibold text-ink">
              Días terminados: {formatQty(real)} vs {formatQty(Math.round(plan))} esperado (
              <span className={total >= 0 ? "text-ok" : "text-hold"}>
                {total > 0 ? "+" : ""}
                {total} %
              </span>
              )
            </span>
          )}
        </Legend>
        <p className="text-[11px] leading-snug text-ink-3">
          Plan = promedio de cada día en las 8 semanas cerradas antes del lunes (
          {shortDay(baselineFrom)} – {shortDay(baselineTo)}); no cambia en la semana. El lunes
          empieza una semana nueva.
        </p>
      </div>
    </Panel>
  );
}

/** Shots per production day (or average per day of each week on long ranges) + 7-day average. */
function DailyChart({ s }: { s: Statistics }) {
  const weekly = s.days.length > 120;
  if (!weekly) {
    const hasTargets = s.days.some((d) => d.target !== null);
    return (
      <Panel
        dense
        title="Disparos por día de producción"
        actions={
          <Legend>
            <LegendKey shape="bar" label="disparos" />
            <LegendKey shape="line" label="línea = promedio de 7 días" />
            {hasTargets && <LegendKey shape="mark" label="marca = meta del día" />}
          </Legend>
        }
      >
        <BarChart
          targets={s.days.map((d) => d.target)}
          ariaLabel="Disparos por día de producción"
          width={760}
          labelSize={10}
          labelEvery={Math.ceil(s.days.length / 15)}
          line={s.days.map((d) => d.avg7)}
          bars={s.days.map((d) => ({
            label: shortDay(d.day),
            value: d.shots,
            title: `${WEEKDAYS[weekday(d.day)]} ${d.day}: ${formatQty(d.shots)} disparos · ${d.machines} máquinas · ${d.stops} paros${d.avg7 ? ` · promedio 7 d ${formatQty(Math.round(d.avg7))}` : ""}${d.target ? ` · meta ${formatQty(Math.round(d.target))} (${Math.round((d.shots / d.target) * 100)} %)` : ""}`,
          }))}
        />
      </Panel>
    );
  }
  // Weeks starting Monday: average shots per production day with data in that week.
  const weeks = new Map<string, { sum: number; n: number }>();
  for (const d of s.days) {
    const monday = addDays(d.day, -((weekday(d.day) + 6) % 7));
    const w = weeks.get(monday) ?? { sum: 0, n: 0 };
    w.sum += d.shots;
    w.n++;
    weeks.set(monday, w);
  }
  const rows = [...weeks.entries()];
  return (
    <Panel dense title="Promedio diario de disparos por semana">
      <BarChart
        ariaLabel="Promedio diario por semana"
        width={760}
        labelSize={10}
        labelEvery={Math.ceil(rows.length / 14)}
        bars={rows.map(([monday, w]) => ({
          label: shortDay(monday),
          value: Math.round(w.sum / w.n),
          title: `Semana del ${monday}: ${formatQty(Math.round(w.sum / w.n))} por día (${w.n} días con datos, ${formatQty(w.sum)} en total)`,
        }))}
      />
    </Panel>
  );
}

function ShiftTable({ s }: { s: Statistics }) {
  const rows = shiftPace(s.shifts);
  const max = Math.max(1, ...rows.map((r) => r.perHour ?? 0));
  return (
    <div className="flex flex-col gap-1">
      <table className={table.table}>
        <thead className={table.thead}>
          <tr>
            <th className={table.th}>Turno</th>
            <th className={table.thNum}>Por día</th>
            <th className={table.th}>Por hora</th>
            <th className={table.thNum}>Paro h/día</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.shift} className={table.tr}>
              <td className={`${table.td} whitespace-nowrap`}>
                <span className="font-semibold">{r.shift}</span>{" "}
                <span className="tabular text-ink-3">{SHIFT_HOURS[r.shift - 1]}</span>
              </td>
              <td className={`${table.tdNum} font-semibold`}>
                {r.perDay === null ? "—" : formatQty(Math.round(r.perDay))}
              </td>
              <td className={`${table.td} w-[38%]`}>
                <span className="flex items-center gap-2">
                  <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${((r.perHour ?? 0) / max) * 100}%` }}
                    />
                  </span>
                  <span className="tabular w-10 text-right">
                    {r.perHour === null ? "—" : formatQty(Math.round(r.perHour))}
                  </span>
                </span>
              </td>
              <td className={table.tdNum}>
                {r.stopHoursPerDay === null ? "—" : r.stopHoursPerDay.toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] leading-snug text-ink-3">
        Agrupado como el Stoppage Report: turnos de {SHIFT_LENGTHS.join(", ")} h, por eso se compara
        «por hora». Los oficiales son los de Symphony (23–7, 7–15, 15–23); su historia se forma con
        las lecturas por hora desde el 22 oct 2026.
      </p>
    </div>
  );
}

function Changes({ s }: { s: Statistics }) {
  const drops = s.machineDrops.filter((m) => m.recentAvg < m.baselineAvg).slice(0, 4);
  const rises = [...s.machineDrops]
    .reverse()
    .filter((m) => m.recentAvg > m.baselineAvg)
    .slice(0, 3);
  const row = (m: Statistics["machineDrops"][number], tone: string) => (
    <li
      key={m.ser}
      className="grid grid-cols-[3.5rem_1fr_auto] items-baseline gap-2 border-b border-line py-px last:border-b-0"
    >
      <span className={`${table.mono} font-semibold text-ink`}>{m.name}</span>
      <span className="tabular truncate text-xs text-ink-3">
        {formatQty(Math.round(m.recentAvg))} vs {formatQty(Math.round(m.baselineAvg))} por día
      </span>
      <span className={`tabular text-right text-sm font-semibold ${tone}`}>
        {m.recentAvg - m.baselineAvg >= 0 ? "+" : ""}
        {formatQty(Math.round(m.recentAvg - m.baselineAvg))}/día
      </span>
    </li>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-0.5">
      <div className="min-h-0 flex-1 relative overflow-y-auto">
        <p className="flex items-center gap-1 text-xs font-semibold text-hold">
          <TrendingDown size={14} aria-hidden />
          Mayores caídas
        </p>
        <ul className="flex flex-col">{drops.map((m) => row(m, "text-hold"))}</ul>
        <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-ok">
          <TrendingUp size={14} aria-hidden />
          Mayores subidas
        </p>
        <ul className="flex flex-col">{rises.map((m) => row(m, "text-ok"))}</ul>
      </div>
      <p className="shrink-0 text-[11px] leading-snug text-ink-3">
        Ordenado por disparos por día, no por %. Una caída a 0 = no disparó en esos 7 días.
      </p>
    </div>
  );
}

/**
 * Today's target (plant rule: Σ standard/h × 24 of the machines running today) against the
 * projected closing. Targets exist only from the day the collector started saving standards.
 * While the collector is stale the projection is not compared (no favorable/unfavorable color).
 */
function TargetKpi({ s, stale }: { s: Statistics; stale: boolean }) {
  const t = s.today;
  const target = t?.target?.target ?? 0;
  const rule = "Meta = Σ estándar por hora × 24 de las máquinas que han disparado desde las 6:00.";
  if (!t || !t.target || target <= 0) {
    return (
      <KpiCard
        size="md"
        label="Meta de hoy"
        value="—"
        // without fresh readings "no machine ran" is not known: say why there is no target
        detail={stale ? <Unreliable /> : "sin máquinas con estándar corriendo hoy"}
        title={rule}
      />
    );
  }
  const ratio = t.projected / target;
  const missing = Math.max(0, target - t.shots);
  const hoursLeft = Math.max(0.1, 24 - t.hoursElapsed);
  const title = `Meta = Σ estándar por hora × 24 de las ${t.target.running} máquinas que han disparado desde las 6:00${
    t.target.withoutStandard ? ` (${t.target.withoutStandard} sin estándar, fuera de la meta)` : ""
  }. Para llegar faltan ${formatQty(Math.round(missing))} disparos: ${formatQty(Math.round(missing / hoursLeft))} por hora en las ${hoursLeft.toFixed(1)} h que quedan.`;
  if (stale) {
    return (
      <KpiCard
        size="md"
        label="Meta de hoy"
        value={formatQty(Math.round(target))}
        detail={
          <>
            <Unreliable /> · proyección {Math.round(ratio * 100)} % de la meta
          </>
        }
        title={`${title} Proyección no confiable: el recolector no ha guardado lecturas recientes.`}
      />
    );
  }
  return (
    <KpiCard
      size="md"
      tone={ratio < 1 ? "critical" : "success"}
      label="Meta de hoy"
      value={formatQty(Math.round(target))}
      detail={
        <span className={`font-semibold ${ratio < 1 ? "text-hold" : "text-ok"}`}>
          {ratio < 1 ? "No llega" : "Llega"}: proyección {Math.round(ratio * 100)} % de la meta
        </span>
      }
      title={title}
    />
  );
}

/** Weekly plan: Monday–Saturday (Sunday does not count), target = daily target × 6. */
function WeekKpi({ s, stale }: { s: Statistics; stale: boolean }) {
  const w = s.week;
  if (!w)
    return <KpiCard size="md" label="Semana (lun–sáb)" value="—" detail="sin lecturas de hoy" />;
  const ratio = w.target ? w.expected / w.target : null;
  const title = `Semana del ${w.monday} al ${w.saturday} (el domingo no cuenta). Proyección = días cerrados + hoy proyectado + promedio de su día para cada día que falta (rango ${formatQty(Math.round(w.low))} – ${formatQty(Math.round(w.high))}).${w.target ? ` Meta semanal = meta del día × 6 = ${formatQty(Math.round(w.target))}.` : ""}`;
  // A forecast: dashed blue; a forecast that misses the target turns critical — only with a
  // target and fresh readings (without them it is not a basis for a verdict).
  return (
    <KpiCard
      size="md"
      tone={!stale && ratio !== null && ratio < 1 ? "critical" : "projection"}
      label="Semana (lun–sáb) cerraría en"
      value={`~${formatQty(Math.round(w.expected))}`}
      detail={
        stale ? (
          <>
            <Unreliable />
            {w.target ? ` · meta ${formatQty(Math.round(w.target))}` : ""}
          </>
        ) : (
          <span
            className={`font-semibold ${ratio === null ? "text-ink-3" : ratio < 1 ? "text-hold" : "text-ok"}`}
          >
            {w.target && ratio !== null
              ? `${ratio < 1 ? "No llega" : "Llega"}: ${Math.round(ratio * 100)} % de la meta ${formatQty(Math.round(w.target))}`
              : "sin meta del día hoy"}
          </span>
        )
      }
      title={stale ? `${title} Proyección no confiable: el recolector no ha guardado lecturas recientes.` : title}
    />
  );
}

/* ───────────── chart legend (one swatch style for every chart on this screen) ───────────── */

function Legend({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
      {children}
    </div>
  );
}

/** Each key mirrors the mark drawn in the chart: bar, line, target mark, dot or forecast band. */
function LegendKey({
  shape,
  label,
}: {
  shape: "bar" | "line" | "mark" | "dot" | "range";
  label: string;
}) {
  const key = {
    bar: <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: CHART.actual }} />,
    line: <span className="h-[2.5px] w-3.5 rounded-full" style={{ background: CHART.average }} />,
    mark: (
      <span
        className="h-0 w-3.5 border-t-[2.5px] border-dashed"
        style={{ borderColor: CHART.goal }}
      />
    ),
    dot: <span className="h-2.5 w-2.5 rounded-full" style={{ background: CHART.target }} />,
    range: (
      <span
        className="h-3 w-2 rounded-full border border-dashed"
        style={{ background: CHART.projection, borderColor: CHART.target }}
      />
    ),
  }[shape];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span aria-hidden className="inline-flex w-3.5 items-center justify-center">
        {key}
      </span>
      {label}
    </span>
  );
}
