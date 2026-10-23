"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BarChart, GOOD, SCRAP, Swatch, dayLabel, hourLabel } from "@/ui/charts";
import { formatQty, formatTime } from "@/ui/format";
import { dailyTarget, production, type RunningMachine } from "@/symphony/production";
import { shiftCounts, shiftLabel, shiftTarget } from "@/symphony/shifts";
import { STATUS_CODES, modeName, statusStyle, type MachineFeed } from "@/symphony/status";

/**
 * Plant production at a glance, from the die cast monitoring service (read-only). Everything is in
 * shots: the feed has no cavities per die, so pieces cannot be computed (shown as DATA GAP).
 * Fits one screen, refreshes itself.
 */
const REFRESH_MS = 15_000;

/** Excel download: report + forecast over this range, plus all the saved real data in it. */
const EXPORT_RANGES = [
  ["30", "30 días"],
  ["90", "90 días"],
  ["365", "1 año"],
  ["todo", "Todo"],
] as const;

/** Neutral single hue for per-machine performance (one series: no legend, the title names it). */
const PERF = "#12324f";

export function ProductionView({ feed, timeZone }: { feed: MachineFeed | null; timeZone: string }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [router]);

  if (!feed) {
    return (
      <p className="rounded border-2 border-hold bg-hold-bg p-4 font-bold text-hold">
        Sin conexión con la pantalla de máquinas (DCM): no hay datos de producción.
      </p>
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
  const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)} %` : "—");

  return (
    <div className="grid h-[calc(100dvh-4rem)] min-h-[36rem] grid-rows-[auto_auto_1fr_1fr] gap-2">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-ink-3">
          En vivo · se actualiza cada 15 s. Historial, tendencias y pronósticos en{" "}
          <Link href="/estadisticas" className="font-bold text-ink underline">
            Estadísticas
          </Link>
          .
        </span>
        <span className="ml-auto text-xs text-ink-3">Exportar datos reales + reporte:</span>
        {EXPORT_RANGES.map(([value, label]) => (
          <a
            key={value}
            href={`/api/export?rango=${value}`}
            className="rounded border-2 border-ink bg-panel px-2 py-0.5 font-bold hover:bg-canvas"
          >
            {label}
          </a>
        ))}
      </div>
      <div className="grid grid-cols-9 gap-2">
        <Kpi
          label="Meta del día (6:00–6:00)"
          value={target.target > 0 ? formatQty(Math.round(target.target)) : "—"}
          sub={
            target.target > 0
              ? `lleva ${formatQty(target.shots)} (${pct(target.shots, target.target)}) · ${target.running.length} corriendo × estándar × 24 h${
                  target.withoutStandard.length
                    ? ` · ${target.withoutStandard.length} sin estándar: ${target.withoutStandard.map((m) => m.name).join(", ")}`
                    : ""
                }`
              : "ninguna máquina ha disparado desde las 6:00"
          }
        />
        <Kpi
          label="Máquinas corriendo"
          value={`${p.running.length} / ${p.machineCount}`}
          sub="con disparos en la última hora"
        />
        <Kpi
          label="Disparos hoy"
          value={formatQty(p.shotsToday)}
          sub={`desde 00:00 · ayer ${formatQty(p.shotsYesterday)}`}
        />
        <Kpi
          label="Scrap hoy"
          value={formatQty(p.scrapToday)}
          sub={`${pct(p.scrapToday, p.shotsToday)} de los disparos`}
          tone={p.scrapToday > 0 ? "hold" : undefined}
        />
        <Kpi
          label="Este turno"
          value={formatQty(shifts.current.total)}
          sub={
            target.target > 0
              ? `meta ${formatQty(Math.round(shiftGoal))} (${pct(shifts.current.total, shiftGoal)}) · ${shiftLabel(shifts.current.shift)} · anterior ${formatQty(shifts.last.total)}`
              : `${shiftLabel(shifts.current.shift)} · anterior ${formatQty(shifts.last.total)}`
          }
        />
        <Kpi
          label="Moldes corriendo"
          value={String(p.dies.length)}
          sub={`${p.parts.length} números de parte distintos`}
        />
        <Kpi
          label="Desempeño"
          value={`${Math.round(p.runningAvgPerformance)} %`}
          sub={`máquinas corriendo · prom. Symphony ${Math.round(feed.plant.avgPerformance)} %`}
        />
        <Kpi
          label="Calidad última hora"
          value={pct(pastHour.ok, pastHour.total)}
          sub={`OK ${formatQty(pastHour.ok)} de ${formatQty(pastHour.total)} · OEE Symphony ${Math.round(feed.plant.avgOee)} %`}
        />
        <div className="rounded border-2 border-dashed border-warn bg-warn-bg p-2">
          <p className="text-xs font-semibold text-warn">Piezas hoy</p>
          <p className="text-lg font-black text-warn">DATA GAP</p>
          <p className="text-xs text-warn">falta: cavidades por molde (piezas por disparo)</p>
        </div>
      </div>

      <div className="grid min-h-0 grid-cols-[5fr_3fr_2fr] gap-2">
        <Panel
          title="Disparos por hora · planta (últimas 24 h)"
          legend={
            <>
              <Swatch color={GOOD} label="Buenos" />
              <Swatch color={SCRAP} label="Scrap" />
            </>
          }
        >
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
                  title: `${label} h (${ago === 0 ? "hora actual" : `hace ${ago} h`}): ${formatQty(total)} disparos · ${formatQty(total - scrap)} buenos · ${formatQty(scrap)} scrap`,
                };
              })
              .reverse()}
          />
        </Panel>
        <Panel
          title="Disparos por día · planta (últimos 10)"
          legend={
            <>
              <Swatch color={GOOD} label="Buenos" />
              <Swatch color={SCRAP} label="Scrap" />
            </>
          }
        >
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
        </Panel>
        <Panel title="Estado y modo de máquinas">
          <StatusBreakdown
            rows={STATUS_CODES.map((code) => ({ code, n: p.statusCounts.get(code) ?? 0 }))}
            modes={[3, 2, 1, 0].map((mode) => ({ mode, n: p.modeCounts.get(mode) ?? 0 }))}
            total={p.machineCount}
          />
        </Panel>
      </div>

      <div className="grid min-h-0 grid-cols-[1fr_1fr] gap-2">
        <Panel title="Desempeño por máquina · última hora (disparos reales ÷ estándar)">
          <BarChart
            ariaLabel="Desempeño por máquina en la última hora"
            width={640}
            color={PERF}
            unit="%"
            labelSize={11}
            reference={{ value: 100, label: "estándar 100 %" }}
            bars={[...p.running]
              .filter((r) => r.machine.detail.standardPerHour > 0)
              .sort((a, b) => b.machine.perf - a.machine.perf)
              .map((r) => ({
                label: r.machine.name.replace(/^DCM\s*/, ""),
                value: Math.round(r.machine.perf * 100),
                title: `${r.machine.name}: ${Math.round(r.machine.perf * 100)} % · ${formatQty(r.shotsLastHour)} disparos de ${formatQty(r.machine.detail.standardPerHour)} estándar/h · ${r.machine.partName ?? "sin parte"}`,
              }))}
          />
        </Panel>
        <Panel title={`Qué está corriendo (${p.running.length} máquinas)`}>
          <RunningTable rows={p.running} timeZone={timeZone} />
        </Panel>
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "hold";
}) {
  return (
    <div
      className={`rounded border-2 p-2 ${tone ? "border-hold bg-hold-bg" : "border-ink bg-panel"}`}
    >
      <p className="truncate text-xs font-semibold text-ink-3">{label}</p>
      <p className={`text-2xl font-black tabular-nums ${tone ? "text-hold" : ""}`}>{value}</p>
      <p className="truncate text-xs text-ink-3" title={sub}>
        {sub}
      </p>
    </div>
  );
}

function Panel({
  title,
  legend,
  children,
}: {
  title: string;
  legend?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-h-0 flex-col rounded border-2 border-ink bg-panel p-2">
      <div className="mb-1 flex items-center gap-3">
        <h2 className="truncate text-sm font-black">{title}</h2>
        {legend && <div className="ml-auto flex gap-3 text-xs">{legend}</div>}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

/** Counts per status (the DCM screen's colors, always with the label) and per mode. */
function StatusBreakdown({
  rows,
  modes,
  total,
}: {
  rows: { code: number; n: number }[];
  modes: { mode: number; n: number }[];
  total: number;
}) {
  return (
    <div className="flex h-full flex-col gap-2 text-sm">
      <ul className="flex flex-col gap-1">
        {rows.map(({ code, n }) => {
          const s = statusStyle(code);
          return (
            <li key={code} className="grid grid-cols-[5.5rem_1fr_2rem] items-center gap-2">
              <span
                className="rounded border border-ink px-1 text-center text-xs font-bold"
                style={{ background: s.color, color: s.ink }}
              >
                {s.label}
              </span>
              <span className="h-2 rounded-full bg-canvas">
                <span
                  className="block h-2 rounded-full bg-ink"
                  style={{ width: `${total ? (n / total) * 100 : 0}%` }}
                />
              </span>
              <span className="text-right font-black tabular-nums">{n}</span>
            </li>
          );
        })}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-x-2 border-t border-line pt-1 text-xs">
        {modes.map(({ mode, n }) => (
          <div key={mode} className="contents">
            <dt className="text-ink-3">Modo {modeName(mode)}</dt>
            <dd className="text-right font-black tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function RunningTable({ rows, timeZone }: { rows: RunningMachine[]; timeZone: string }) {
  const sorted = [...rows].sort(
    (a, b) => Number(/\d+/.exec(a.machine.name)?.[0]) - Number(/\d+/.exec(b.machine.name)?.[0]),
  );
  return (
    <div className="h-full overflow-hidden">
      <table className="w-full table-fixed text-xs">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="w-14 font-semibold">Máquina</th>
            <th className="w-24 font-semibold">Molde</th>
            <th className="w-32 font-semibold">Nº de parte</th>
            <th className="font-semibold">Parte</th>
            <th className="w-16 text-right font-semibold">Hoy</th>
            <th className="w-12 text-right font-semibold">Desemp.</th>
            <th className="w-12 text-right font-semibold">Último</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const s = statusStyle(r.machine.status);
            return (
              <tr key={r.machine.ser} className="border-t border-line">
                <td className="font-black">
                  <span
                    className="mr-1 inline-block h-2 w-2 rounded-full border border-ink"
                    style={{ background: s.color }}
                    title={s.label}
                  />
                  {r.machine.name.replace(/^DCM\s*/, "")}
                </td>
                <td className="truncate tabular-nums">{r.machine.detail.dieId ?? "—"}</td>
                <td className="truncate tabular-nums">{r.machine.part ?? "—"}</td>
                <td className="truncate" title={r.machine.partName ?? undefined}>
                  {r.machine.partName ?? "—"}
                </td>
                <td className="text-right font-bold tabular-nums">{formatQty(r.shotsToday)}</td>
                <td className="text-right tabular-nums">
                  {r.machine.detail.standardPerHour > 0
                    ? `${Math.round(r.machine.perf * 100)} %`
                    : "—"}
                </td>
                <td className="text-right tabular-nums text-ink-3">
                  {r.machine.lastShot ? formatTime(r.machine.lastShot, timeZone) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
