"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { WEEKDAYS, addDays, weekday, weekdayPlural } from "@/history/analytics";
import type { Statistics } from "@/history/statistics";
import { ACTUAL, BarChart, GOOD, PlanVsActualChart } from "@/ui/charts";
import { formatQty, formatTime } from "@/ui/format";

/**
 * Statistics (what happened), analytics (patterns) and projections (what is likely next) from the
 * saved history. Every projection states its method; the plant's production target is not
 * recorded anywhere, so compliance is shown as DATA GAP instead of being made up. One screen.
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

export function StatisticsView({ stats: s, range }: { stats: Statistics; range: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  const t = s.totals;
  const health = s.health.find((h) => h.job === "estado");
  return (
    <div className="grid h-[calc(100dvh-4rem)] min-h-[40rem] grid-rows-[auto_auto_1fr_1fr] gap-2">
      <div className="flex items-center gap-3 text-sm">
        <nav className="flex overflow-hidden rounded border-2 border-ink font-bold">
          {RANGES.map(([value, label]) => (
            <Link
              key={value}
              href={`/estadisticas?rango=${value}`}
              className={value === range ? "bg-ink px-3 py-1 text-white" : "bg-panel px-3 py-1"}
            >
              {label}
            </Link>
          ))}
        </nav>
        <span className="text-ink-3">
          {s.range.from} a {s.range.to} · {formatQty(s.coverage.daysWithData)} de{" "}
          {formatQty(s.coverage.daysInRange)} días con producción · día de producción 6:00–6:00 ·
          disparos (no piezas)
          {s.coverage.unconfirmedDays.length > 0 && (
            <span
              className="font-bold text-warn"
              title={`El Stoppage Report vino vacío estos días: ${s.coverage.unconfirmedDays.join(", ")}. No se cuentan como cero ni entran a los promedios hasta confirmar si hubo paro de planta.`}
            >
              {" "}
              · {s.coverage.unconfirmedDays.length} días vacíos sin confirmar
            </span>
          )}
        </span>
        <span className={`ml-auto text-xs ${health?.lastError ? "text-hold" : "text-ink-3"}`}>
          {health?.lastError
            ? `Recolector: ${health.lastError}`
            : health?.lastOk
              ? `Recolector al día · ${formatTime(health.lastOk)}`
              : "Recolector sin datos"}
        </span>
        <a
          href={`/api/export?rango=${range}`}
          className="rounded border-2 border-ink bg-brand px-3 py-1 font-bold text-brand-ink"
        >
          Exportar Excel con reporte
        </a>
      </div>

      <div className="grid grid-cols-7 gap-2">
        <Kpi
          label="Disparos en el periodo"
          value={formatQty(t.shots)}
          sub={`${formatQty(Math.round(t.avgPerDay))} por día en promedio`}
        />
        <Kpi
          label="Tendencia"
          value={`${s.trendPer30 >= 0 ? "+" : ""}${formatQty(Math.round(s.trendPer30))}/día`}
          sub={`cada 30 días · últ. 28 d ${s.change28 === null ? "—" : pctText(s.change28)} vs 28 previos`}
        />
        <Kpi
          label="Horas de paro"
          value={formatQty(Math.round(t.stopS / 3600))}
          sub={`${formatQty(t.stops)} paros · suma de todas las máquinas`}
        />
        <Kpi
          label={s.today ? `Hoy (${shortDay(s.today.day)}) cerraría en` : "Hoy"}
          value={s.today ? `~${formatQty(Math.round(s.today.projected))}` : "—"}
          sub={
            s.today
              ? `lleva ${formatQty(s.today.shots)} · ${
                  s.today.sameWeekday.mean
                    ? pctText(s.today.projected / s.today.sameWeekday.mean - 1)
                    : "—"
                } vs ${weekdayPlural(weekday(s.today.day))} típicos`
              : "sin lecturas de hoy"
          }
          method="Lo producido + promedio de cada turno restante en ese día de la semana (8 semanas)."
        />
        <Kpi
          label={s.month ? `Cierre de ${s.month.label}` : "Cierre del mes"}
          value={s.month ? `~${formatQty(Math.round(s.month.expected))}` : "—"}
          sub={
            s.month
              ? `${formatQty(Math.round(s.month.low))} – ${formatQty(Math.round(s.month.high))}${
                  s.month.lastYearSameMonth
                    ? ` · ${pctText(s.month.expected / s.month.lastYearSameMonth - 1)} vs año pasado`
                    : ""
                }`
              : ""
          }
          method="Cerrado + hoy proyectado + promedio de su día de la semana para cada día restante; rango ±1σ."
        />
        <TargetKpi s={s} />
        <WeekKpi s={s} />
      </div>

      <div className="grid min-h-0 grid-cols-[5fr_3fr_3fr] gap-2">
        <DailyChart s={s} />
        <Panel title="Día de la semana · promedio de disparos">
          <BarChart
            ariaLabel="Promedio por día de la semana"
            width={420}
            labelSize={12}
            bars={WEEK_ORDER.map((w) => {
              const d = s.weekdays[w];
              return {
                label: WEEKDAYS[w].slice(0, 3),
                value: Math.round(d.mean),
                title: `${WEEKDAYS[w]}: ${formatQty(Math.round(d.mean))} en promedio · desviación ${formatQty(Math.round(d.sd))} · ${d.days} días`,
              };
            })}
          />
        </Panel>
        <Panel title="Turnos (Stoppage Report de Symphony)">
          <ShiftTable s={s} />
        </Panel>
      </div>

      <div className="grid min-h-0 grid-cols-[4fr_3fr_3fr] gap-2">
        <Panel title="Máquinas · disparos en el periodo">
          <BarChart
            ariaLabel="Disparos por máquina"
            width={600}
            labelSize={11}
            bars={s.machines.slice(0, 20).map((m) => ({
              label: m.name.replace(/^DCM\s*/, ""),
              value: m.shots,
              title: `${m.name}: ${formatQty(m.shots)} disparos (${t.shots ? ((m.shots / t.shots) * 100).toFixed(1) : 0} %) · ${m.activeDays} días activos · ${formatQty(Math.round(m.stopS / 3600))} h de paro`,
            }))}
          />
        </Panel>
        <WeekPlanPanel s={s} />
        <Panel title="Cambios por máquina · últimos 7 días vs sus 8 semanas">
          <Changes s={s} />
        </Panel>
      </div>
    </div>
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
      title={`Semana ${short(monday)} – ${short(addDays(monday, 6))} · lo esperado (fijado el lunes) vs lo real`}
    >
      <div className="flex h-full min-h-0 flex-col">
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
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink-3">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: GOOD }} />
            esperado (banda = rango probable)
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: ACTUAL }} />
            real
          </span>
          {done.length > 0 && total !== null && (
            <span className="font-bold text-ink">
              Días terminados: {formatQty(real)} vs {formatQty(Math.round(plan))} esperado (
              {total > 0 ? "+" : ""}
              {total} %)
            </span>
          )}
        </p>
        <p className="text-xs text-ink-3">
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
    return (
      <Panel
        title={`Disparos por día de producción · línea = promedio de 7 días${
          s.days.some((d) => d.target !== null) ? " · marca = meta del día" : ""
        }`}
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
    <Panel title="Promedio diario de disparos por semana">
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
  const rows = s.shifts.map((x) => ({
    ...x,
    perDay: x.days ? x.shots / x.days : 0,
    perHour: x.days ? x.shots / x.days / [8.5, 8, 7.5][x.shift - 1] : 0,
  }));
  const max = Math.max(1, ...rows.map((r) => r.perHour));
  return (
    <div className="flex h-full flex-col justify-between text-sm">
      <table className="w-full text-left">
        <thead className="text-xs text-ink-3">
          <tr>
            <th className="font-semibold">Turno</th>
            <th className="text-right font-semibold">Por día</th>
            <th className="font-semibold">Por hora</th>
            <th className="text-right font-semibold">Paro h/día</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.shift} className="border-t border-line">
              <td className="py-1">
                <span className="font-black">{r.shift}</span>{" "}
                <span className="text-xs text-ink-3">{SHIFT_HOURS[r.shift - 1]}</span>
              </td>
              <td className="text-right font-bold tabular-nums">
                {formatQty(Math.round(r.perDay))}
              </td>
              <td className="w-28 px-2">
                <span className="flex items-center gap-1 text-xs tabular-nums">
                  <span
                    className="inline-block h-3 rounded-sm"
                    style={{ width: `${(r.perHour / max) * 60}%`, background: GOOD }}
                  />
                  {formatQty(Math.round(r.perHour))}
                </span>
              </td>
              <td className="text-right tabular-nums">
                {r.days ? (r.stopS / 3600 / r.days).toFixed(1) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-ink-3">
        Historia agrupada como el Stoppage Report (turnos de 8.5, 8 y 7.5 h: compare «por hora»).
        Los turnos oficiales son los configurados en Symphony (23–7, 7–15, 15–23); su historia se
        forma con las lecturas por hora desde el 22 oct 2026.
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
    <li key={m.ser} className="grid grid-cols-[3.5rem_1fr_auto] gap-2">
      <span className="font-black">{m.name}</span>
      <span className="truncate text-xs text-ink-3">
        {formatQty(Math.round(m.recentAvg))} vs {formatQty(Math.round(m.baselineAvg))} por día
      </span>
      <span className={`text-right font-bold tabular-nums ${tone}`}>
        {m.recentAvg - m.baselineAvg >= 0 ? "+" : ""}
        {formatQty(Math.round(m.recentAvg - m.baselineAvg))}/día
      </span>
    </li>
  );
  return (
    <div className="flex h-full flex-col gap-1 text-sm">
      <p className="text-xs font-bold text-hold">Mayores caídas</p>
      <ul className="flex flex-col gap-0.5">{drops.map((m) => row(m, "text-hold"))}</ul>
      <p className="mt-1 text-xs font-bold text-ok">Mayores subidas</p>
      <ul className="flex flex-col gap-0.5">{rises.map((m) => row(m, "text-ok"))}</ul>
      <p className="mt-auto text-xs text-ink-3">
        Ordenado por disparos por día, no por %. Una caída a 0 = no disparó en esos 7 días.
      </p>
    </div>
  );
}

/**
 * Today's target (plant rule: Σ standard/h × 24 of the machines running today) against the
 * projected closing. Targets exist only from the day the collector started saving standards.
 */
function TargetKpi({ s }: { s: Statistics }) {
  const t = s.today;
  const target = t?.target?.target ?? 0;
  if (!t || !t.target || target <= 0) {
    return (
      <Kpi
        label="Meta de hoy"
        value="—"
        sub="sin máquinas con estándar corriendo hoy"
        method="Meta = Σ estándar por hora × 24 de las máquinas que han disparado desde las 6:00."
      />
    );
  }
  const ratio = t.projected / target;
  const missing = Math.max(0, target - t.shots);
  const hoursLeft = Math.max(0.1, 24 - t.hoursElapsed);
  return (
    <div
      className={`rounded border-2 p-2 ${ratio < 1 ? "border-hold bg-hold-bg" : "border-ok bg-ok-bg"}`}
      title={`Meta = Σ estándar por hora × 24 de las ${t.target.running} máquinas que han disparado desde las 6:00${
        t.target.withoutStandard
          ? ` (${t.target.withoutStandard} sin estándar, fuera de la meta)`
          : ""
      }. Para llegar faltan ${formatQty(Math.round(missing))} disparos: ${formatQty(Math.round(missing / hoursLeft))} por hora en las ${hoursLeft.toFixed(1)} h que quedan.`}
    >
      <p className="truncate text-xs font-semibold text-ink-3">Meta de hoy</p>
      <p className="text-2xl font-black tabular-nums">{formatQty(Math.round(target))}</p>
      <p className={`truncate text-xs font-bold ${ratio < 1 ? "text-hold" : "text-ok"}`}>
        {ratio < 1 ? "No llega" : "Llega"}: proyección {Math.round(ratio * 100)} % de la meta
      </p>
    </div>
  );
}

/** Weekly plan: Monday–Saturday (Sunday does not count), target = daily target × 6. */
function WeekKpi({ s }: { s: Statistics }) {
  const w = s.week;
  if (!w) return <Kpi label="Semana (lun–sáb)" value="—" sub="sin lecturas de hoy" />;
  const ratio = w.target ? w.expected / w.target : null;
  const tone =
    ratio === null
      ? "border-ink bg-panel"
      : ratio < 1
        ? "border-hold bg-hold-bg"
        : "border-ok bg-ok-bg";
  return (
    <div
      className={`rounded border-2 p-2 ${tone}`}
      title={`Semana del ${w.monday} al ${w.saturday} (el domingo no cuenta). Proyección = días cerrados + hoy proyectado + promedio de su día para cada día que falta (rango ${formatQty(Math.round(w.low))} – ${formatQty(Math.round(w.high))}).${w.target ? ` Meta semanal = meta del día × 6 = ${formatQty(Math.round(w.target))}.` : ""}`}
    >
      <p className="truncate text-xs font-semibold text-ink-3">Semana (lun–sáb) cerraría en</p>
      <p className="text-2xl font-black tabular-nums">~{formatQty(Math.round(w.expected))}</p>
      <p
        className={`truncate text-xs font-bold ${ratio === null ? "text-ink-3" : ratio < 1 ? "text-hold" : "text-ok"}`}
      >
        {w.target && ratio !== null
          ? `${ratio < 1 ? "No llega" : "Llega"}: ${Math.round(ratio * 100)} % de la meta ${formatQty(Math.round(w.target))}`
          : "sin meta del día hoy"}
      </p>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  method,
}: {
  label: string;
  value: string;
  sub: string;
  method?: string;
}) {
  return (
    <div className="rounded border-2 border-ink bg-panel p-2" title={method}>
      <p className="truncate text-xs font-semibold text-ink-3">{label}</p>
      <p className="text-2xl font-black tabular-nums">{value}</p>
      <p className="truncate text-xs text-ink-3" title={sub}>
        {sub}
      </p>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col rounded border-2 border-ink bg-panel p-2">
      <h2 className="mb-1 truncate text-sm font-black">{title}</h2>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}
