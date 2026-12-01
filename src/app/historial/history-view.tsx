"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { History } from "lucide-react";
import {
  collectionGaps,
  machineTimeline,
  type MachineTimeline,
  type PartChange,
  type StateRow,
} from "@/history/timeline";
import { RANGES, type RangeKey } from "@/history/timeline-ranges";
import { STATUS_CODES, statusStyle } from "@/symphony/status";
import { BarChart, GOOD, SCRAP } from "@/ui/charts";
import { formatQty } from "@/ui/format";
import {
  Banner,
  EmptyState,
  KpiCard,
  PageHeader,
  Panel,
  StatusLegend,
  StatusSwatch,
  btnSecondary,
  segItem,
  segmented,
  table,
} from "@/ui/kit";
import { STATUS, UI } from "@/ui/tokens";
import { hourlyTotals } from "@/metrics/hourly";
import { captureLevel } from "@/metrics/quality";
import {
  COMPARABLE_MIN_SHARE,
  formatHours,
  historyBehavior,
  type HistoryBehavior,
  type RankedMachine,
  type ShareRanking,
} from "@/insights/history";

type Row = StateRow & { ser: string };
/** scrap null = unknown (hour recovered from per-shot history, which has no scrap). */
type Hour = { ser: string; name: string; hour: number; shots: number; scrap: number | null };
type Machine = {
  name: string;
  ser: string | null;
  slot: string | null;
  duplicateOf: string | null;
};

type MachineSummary = {
  /** Serial (unique; two Symphony entries can share a name), or the name when not in Symphony. */
  id: string;
  name: string;
  /** Shown after the name: not on the map / duplicate entry / not in Symphony. */
  note: string | null;
  ser: string | null;
  timeline: MachineTimeline | null;
  hours: Hour[];
  shots: number;
  scrap: number;
  /** Shots of the hours whose scrap is known (the base of the scrap %). */
  scrapShots: number;
  /** Time with data (status known), the base of the percentages. */
  recordedMs: number;
};

/** "Sin datos": the light gray of STATUS.noData with a light diagonal hatch, never Offline's tone. */
const NO_DATA_FILL = `repeating-linear-gradient(135deg, ${STATUS.noData.color} 0 3px, ${UI.surface2} 3px 6px)`;

/**
 * What each machine did in the last 24 h / 3 / 7 days, as a plain table: what it ran, shots,
 * scrap, how its time was split between the die cast screen's statuses, and part changes. Click a
 * machine for its shots chart, parts and changes. Times without data are said once, at the top.
 */
export function HistoryView({
  rows,
  hours,
  machines,
  from,
  to,
  range,
  timeZone,
}: {
  rows: Row[];
  hours: Hour[];
  machines: Machine[];
  from: number;
  to: number;
  range: RangeKey;
  timeZone: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const summaries = useMemo<MachineSummary[]>(() => {
    const rowsBySer = group(rows, (r) => r.ser);
    const hoursBySer = group(hours, (h) => h.ser);
    return machines.map((m) => {
      const timeline = m.ser ? machineTimeline(rowsBySer.get(m.ser) ?? [], from, to) : null;
      const h = (m.ser && hoursBySer.get(m.ser)) || [];
      return {
        id: m.ser ?? m.name,
        name: m.name,
        note: !m.ser
          ? "no está en Symphony"
          : m.duplicateOf
            ? "entrada duplicada en Symphony"
            : !m.slot
              ? "fuera del mapa"
              : null,
        ser: m.ser,
        timeline,
        hours: h,
        shots: h.reduce((a, x) => a + x.shots, 0),
        scrap: h.reduce((a, x) => a + (x.scrap ?? 0), 0),
        scrapShots: h.reduce((a, x) => a + (x.scrap === null ? 0 : x.shots), 0),
        recordedMs: timeline ? to - from - (timeline.byStatus.get(null) ?? 0) : 0,
      };
    });
  }, [rows, hours, machines, from, to]);
  const fmt = useMemo(() => timeFormat(timeZone), [timeZone]);
  const gaps = collectionGaps(
    summaries.flatMap((s) => (s.timeline ? [s.timeline] : [])),
    from,
    to,
  );
  const sel = summaries.find((s) => s.id === selected && s.timeline);
  // Plant totals from the central metrics: every machine Symphony reports (on the map or not),
  // with the capture per expected machine-hour, so a gap is never read as zero production.
  const plant = useMemo(
    () =>
      hourlyTotals(
        hours,
        summaries.flatMap((s) => (s.ser ? [s.ser] : [])),
        from,
        to,
        { timeZone, window: "horas de reloj de la ventana (ventana móvil)" },
      ),
    [hours, summaries, from, to, timeZone],
  );
  // Notable behavior of the period, from the recorded state only (pure rules in src/insights).
  const behavior = useMemo(
    () =>
      historyBehavior(
        summaries.map((s) => ({
          id: s.id,
          name: s.name,
          byStatus: s.timeline?.byStatus ?? null,
          recordedMs: s.recordedMs,
        })),
        to - from,
        captureLevel(plant.totals.capture),
      ),
    [summaries, plant, from, to],
  );

  return (
    <div className="grid h-[calc(100dvh-5rem)] min-h-[32rem] grid-cols-[minmax(0,1fr)_26rem] gap-3 2xl:grid-cols-[minmax(0,1fr)_30rem]">
      <div className="flex min-h-0 min-w-0 flex-col gap-2">
        <PageHeader
          title="Historial de máquinas"
          subtitle={
            <>
              <span className="tabular font-mono">
                {fmt.dateTime(from)} → {fmt.dateTime(to)}
              </span>{" "}
              · clic en una máquina para ver su detalle
            </>
          }
          right={
            <nav className={segmented} aria-label="Periodo">
              {(Object.keys(RANGES) as RangeKey[]).map((k) => (
                <Link
                  key={k}
                  href={`/historial?rango=${k}`}
                  aria-current={k === range ? "page" : undefined}
                  className={segItem(k === range)}
                >
                  Últimas {RANGES[k].label}
                </Link>
              ))}
            </nav>
          }
        />
        {gaps.length > 0 && (
          <Banner tone="warning" className="border border-l-[3px] border-warn/20 text-xs">
            <b>Sin registro de estado</b>{" "}
            <span className="tabular font-mono">
              {gaps.map((g) => `${fmt.dateTime(g.from)} → ${fmt.dateTime(g.to)}`).join(" · ")}
            </span>
            : el recolector no estaba corriendo, así que esas horas no cuentan en &quot;Cómo pasó
            el tiempo&quot;. Los disparos sí se recuperan, pero solo de las últimas 24 h antes de
            que volviera a correr.
          </Banner>
        )}
        <Panel className="flex-1" bodyClassName="flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 relative overflow-auto rounded-t-card">
            <table className={`${table.table} min-w-[46rem] table-fixed`}>
              <colgroup>
                <col className="w-28" />
                <col className="w-[24%]" />
                <col className="w-20" />
                <col className="w-28" />
                <col />
                <col className="w-20" />
              </colgroup>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>Máquina</th>
                  <th className={table.th}>Qué corrió</th>
                  <th className={table.thNum}>Disparos</th>
                  <th className={table.thNum}>Scrap</th>
                  <th className={table.th}>Cómo pasó el tiempo (con datos)</th>
                  <th className={table.thNum}>Cambios</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <MachineRow
                    key={s.id}
                    s={s}
                    selected={selected === s.id}
                    onClick={() => setSelected(selected === s.id ? null : s.id)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <StatusLegend
            className="border-t border-line px-3 py-1.5"
            extra={
              <>
                <NoDataSwatch />
                <span className="text-xs text-ink-3">· estados de la pantalla DCM</span>
              </>
            }
          />
        </Panel>
      </div>
      <aside className="flex min-h-0 flex-col gap-2 relative overflow-y-auto">
        {sel ? (
          <MachinePanel
            s={sel}
            from={from}
            to={to}
            range={range}
            fmt={fmt}
            onClose={() => setSelected(null)}
          />
        ) : (
          <PlantChanges
            summaries={summaries}
            plant={plant}
            behavior={behavior}
            // anything less than a full record: changes may have happened unseen
            incomplete={gaps.length > 0 || !behavior?.representative}
            fmt={fmt}
            onSelect={setSelected}
          />
        )}
      </aside>
    </div>
  );
}

/**
 * One table row. The whole row is clickable; the machine name is the keyboard-focusable button
 * (its click bubbles to the row, which does the toggle).
 */
function MachineRow({
  s,
  selected,
  onClick,
}: {
  s: MachineSummary;
  selected: boolean;
  onClick: () => void;
}) {
  const t = s.timeline;
  const parts = t ? [...new Set(t.runs.map((r) => r.part))] : [];
  const last = t?.runs.at(-1);
  const shares = t ? statusShares(t, s.recordedMs) : [];
  const noData = !t || s.recordedMs === 0;
  const td = `${table.td} h-7`;
  const tdNum = `${table.tdNum} h-7`;
  return (
    <tr
      onClick={noData ? undefined : onClick}
      className={`${table.tr} ${noData ? "" : "cursor-pointer"} ${
        selected ? "bg-selected shadow-[inset_3px_0_0_var(--color-accent)] hover:bg-selected" : ""
      }`}
    >
      <td className={td}>
        <button
          type="button"
          disabled={noData}
          aria-pressed={selected}
          title={s.note ? `${s.name}: ${s.note}` : s.name}
          className="block max-w-full truncate text-left font-mono text-[11.5px] font-semibold text-ink disabled:cursor-default disabled:text-ink-3"
        >
          {s.name}
        </button>
      </td>
      {noData ? (
        <>
          <td colSpan={3} className={`${td} truncate text-ink-3`}>
            {s.note ? `${s.note} · ` : ""}
            {s.ser ? "sin datos en el periodo" : "sin captura (no es cero)"}
          </td>
          <td className={td}>
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-3 min-w-0 flex-1 rounded-full"
                style={{ background: NO_DATA_FILL }}
                title="Sin datos en el periodo"
              />
              <span className="w-40 shrink-0 text-ink-3">sin datos</span>
            </span>
          </td>
          <td className={`${tdNum} text-ink-3`}>—</td>
        </>
      ) : (
        <>
          <td className={td}>
            <span className="block truncate" title={parts.join(", ")}>
              {s.note && <span className="mr-1 font-semibold text-warn">{s.note} ·</span>}
              {last?.part ? (
                <span className={table.mono}>{last.part}</span>
              ) : (
                <span className="text-ink-3">—</span>
              )}
              {parts.length > 1 && <span className="text-ink-3"> +{parts.length - 1} más</span>}
            </span>
          </td>
          <td className={`${tdNum} font-semibold`}>
            {s.hours.length ? formatQty(s.shots) : "—"}
          </td>
          <td className={tdNum}>
            {s.scrapShots > 0 ? (
              <>
                {formatQty(s.scrap)}{" "}
                <span className="text-ink-3">
                  ({Math.round((s.scrap / s.scrapShots) * 100)} %)
                </span>
              </>
            ) : (
              "—"
            )}
          </td>
          <td className={td}>
            <span className="flex min-w-0 items-center gap-2">
              <ShareBar shares={shares} />
              <span className="tabular w-40 shrink-0 truncate text-ink-3">
                {shares
                  .slice(0, 2)
                  .map((x) => `${x.label} ${x.pct} %`)
                  .join(" · ")}
              </span>
            </span>
          </td>
          <td className={tdNum}>{t!.changes.length || <span className="text-ink-3">—</span>}</td>
        </>
      )}
    </tr>
  );
}

/** Share of the recorded time in each status, largest first. */
function statusShares(t: MachineTimeline, recordedMs: number) {
  return STATUS_CODES.map((code) => {
    const ms = t.byStatus.get(code) ?? 0;
    return {
      code,
      ms,
      pct: recordedMs ? Math.round((ms / recordedMs) * 100) : 0,
      ...statusStyle(code),
    };
  })
    .filter((x) => x.ms > 0)
    .sort((a, b) => b.ms - a.ms);
}

/** 12px bar on a light-gray track, rounded ends, a hairline between segments. */
function ShareBar({ shares }: { shares: ReturnType<typeof statusShares> }) {
  const total = shares.reduce((a, x) => a + x.ms, 0);
  return (
    <span className="flex h-3 min-w-0 flex-1 gap-px overflow-hidden rounded-full bg-surface-2">
      {shares.map((x) => (
        <span
          key={x.code}
          className="min-w-px"
          style={{ width: `${(x.ms / total) * 100}%`, background: x.color }}
          title={`${x.label}: ${x.pct} % (${duration(x.ms)})`}
        />
      ))}
    </span>
  );
}

/** Legend entry for rows without data: same hatch as their track. */
function NoDataSwatch() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-3">
      <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: NO_DATA_FILL }} />
      Sin datos
    </span>
  );
}

function MachinePanel({
  s,
  from,
  to,
  range,
  fmt,
  onClose,
}: {
  s: MachineSummary;
  from: number;
  to: number;
  range: RangeKey;
  fmt: TimeFormat;
  onClose: () => void;
}) {
  const t = s.timeline!;
  const shares = statusShares(t, s.recordedMs);
  const byDay = range !== "24h";
  const bars = shotBars(s.hours, from, to, byDay, fmt);
  return (
    <>
      <Panel
        className="shrink-0"
        title={<span className="font-mono text-base">{s.name}</span>}
        actions={
          <button type="button" onClick={onClose} className={btnSecondary}>
            Ver toda la planta
          </button>
        }
      >
        <h3 className="text-xs font-semibold text-ink">
          Disparos por {byDay ? "día" : "hora"} ·{" "}
          <span className="tabular">{formatQty(s.shots)}</span> en total
        </h3>
        {/* the chart fills its box: give the box the chart's own proportions */}
        <div style={{ aspectRatio: "460 / 160" }}>
          <BarChart
            bars={bars}
            width={460}
            height={160}
            labelSize={byDay ? 11 : 9}
            labelEvery={byDay ? 1 : 2}
            ariaLabel={`Disparos de ${s.name}`}
          />
        </div>
        <p className="flex justify-center gap-4">
          <StatusSwatch color={GOOD} label="Buenos" />
          <StatusSwatch color={SCRAP} label="Scrap" />
        </p>
      </Panel>
      <Panel
        className="shrink-0"
        title="Cómo pasó el tiempo"
        subtitle={`${duration(s.recordedMs)} con datos de ${duration(to - from)}`}
      >
        <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
          {shares.map((x) => (
            <li key={x.code} className="tabular flex items-center gap-1">
              <StatusSwatch color={x.color} label={x.label} />
              <span className="ml-auto font-semibold text-ink">{x.pct} %</span>
              <span className="w-14 text-right text-ink-3">{duration(x.ms)}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="shrink-0" title="Qué corrió">
        {t.runs.length === 0 ? (
          <EmptyState>Sin número de parte registrado en el periodo.</EmptyState>
        ) : (
          <ul className="max-h-[min(14rem,30dvh)] relative overflow-y-auto text-xs">
            {t.runs
              .slice()
              .reverse()
              .map((r) => (
                <li key={r.from} className="border-b border-line py-1 last:border-0">
                  <p className="flex gap-2">
                    <span className={`${table.mono} font-semibold text-ink`}>{r.part}</span>
                    <span className="truncate text-ink-3" title={r.partName ?? undefined}>
                      {r.partName}
                    </span>
                  </p>
                  <p className="tabular text-ink-3">
                    Molde <span className="font-mono">{r.dieId ?? "—"}</span> ·{" "}
                    <span className="font-mono">
                      {fmt.dateTime(r.from)} → {fmt.dateTime(r.to)}
                    </span>
                  </p>
                </li>
              ))}
          </ul>
        )}
      </Panel>
      <ChangesList
        title={`Cambios de parte (${t.changes.length})`}
        items={t.changes.map((change) => ({ machine: null, change }))}
        incomplete={collectionGaps([t], from, to).length > 0}
        fmt={fmt}
      />
    </>
  );
}

/** Shots per hour (24 h) or per plant day (3 / 7 days); hours without a reading show as 0. */
function shotBars(hours: Hour[], from: number, to: number, byDay: boolean, fmt: TimeFormat) {
  const H = 3_600_000;
  const byHour = new Map(hours.map((h) => [h.hour, h]));
  if (!byDay) {
    const bars = [];
    for (let t = Math.floor(from / H) * H + H; t < to; t += H) {
      const h = byHour.get(t);
      bars.push({
        label: fmt.hour(t),
        value: (h?.shots ?? 0) - (h?.scrap ?? 0),
        scrap: h?.scrap ?? 0,
        title: h
          ? `${fmt.dateTime(t)}: ${formatQty(h.shots)} disparos · ${h.scrap === null ? "scrap sin dato (hora recuperada)" : `${formatQty(h.scrap)} scrap`}`
          : `${fmt.dateTime(t)}: sin datos`,
      });
    }
    return bars;
  }
  const days = new Map<string, { shots: number; scrap: number }>();
  for (let t = from; t < to + 1; t += H) days.set(fmt.day(t), { shots: 0, scrap: 0 });
  for (const h of hours) {
    const d = days.get(fmt.day(h.hour));
    if (d) {
      d.shots += h.shots;
      d.scrap += h.scrap ?? 0;
    }
  }
  return [...days.entries()].map(([label, d]) => ({
    label,
    value: d.shots - d.scrap,
    scrap: d.scrap,
    title: `${label}: ${formatQty(d.shots)} disparos · ${formatQty(d.scrap)} scrap`,
  }));
}

function PlantChanges({
  summaries,
  plant,
  behavior,
  incomplete: recordIncomplete,
  fmt,
  onSelect,
}: {
  summaries: MachineSummary[];
  plant: ReturnType<typeof hourlyTotals>;
  behavior: HistoryBehavior | null;
  /** The state record does not cover the whole period (changes may be missing). */
  incomplete: boolean;
  fmt: TimeFormat;
  onSelect: (id: string) => void;
}) {
  const items = summaries
    .flatMap((s) =>
      s.timeline ? s.timeline.changes.map((change) => ({ machine: s.name, id: s.id, change })) : [],
    )
    .sort((a, b) => b.change.at - a.change.at);
  const { value, capture, provenance } = plant.totals;
  const level = captureLevel(capture);
  const pct = (x: number) => `${Math.round(x * 100)} %`;
  const incomplete = level !== "completa";
  const captureText = (
    <>
      Captura {level}: <span className="tabular">{formatQty(capture.capturedMachineHours)}</span>{" "}
      de <span className="tabular">{formatQty(capture.expectedMachineHours)}</span> máquina-hora
      esperadas · {provenance.machines.length} máquinas de Symphony (incluye las que no están en el
      mapa).
      {incomplete && " Los totales solo cuentan lo capturado: no son el total real."}
    </>
  );
  return (
    <>
      <Panel className="shrink-0" title="Toda la planta" bodyClassName="flex flex-col gap-2 px-3 pb-3">
        <div className="grid grid-cols-2 gap-2">
          <KpiCard
            size="md"
            label="Disparos"
            value={`${incomplete ? "≥ " : ""}${formatQty(value.shots)}`}
            detail={`captura ${pct(capture.coverage)}`}
          />
          <KpiCard
            size="md"
            tone="critical"
            label="Scrap (Symphony)"
            value={formatQty(value.scrap)}
            detail={value.scrapRate !== null ? `${pct(value.scrapRate)} de los disparos` : undefined}
          />
          <KpiCard size="md" label="Cambios de parte" value={String(items.length)} />
          <KpiCard
            size="md"
            tone={incomplete ? "warning" : "default"}
            label="Cobertura de captura"
            value={pct(capture.coverage)}
            detail={`captura ${level}`}
          />
        </div>
        {incomplete ? (
          <Banner tone="warning" compact>
            {captureText}
          </Banner>
        ) : (
          <p className="text-xs leading-snug text-ink-3">{captureText}</p>
        )}
        <p className="text-xs leading-snug text-ink-3">
          Disparos, no piezas. «Scrap» es la clasificación de Symphony, aún sin confirmar como
          piezas rechazadas.
          {plant.issues.length > 0 && ` · ${plant.issues.length} anomalías de datos detectadas.`}
        </p>
      </Panel>
      {behavior && <BehaviorPanel b={behavior} onSelect={onSelect} />}
      <ChangesList
        title="Cambios de parte en el periodo"
        items={items}
        incomplete={recordIncomplete}
        fmt={fmt}
        onSelect={onSelect}
      />
    </>
  );
}

/**
 * "Comportamiento destacado": the machines with the largest share of their recorded time in Fault,
 * and the least covered by the state record. Rules and limits in src/insights/history; here only
 * the drawing. Each figure shows the recorded time it stands on. Kept compact: the aside has to
 * hold "Toda la planta", this panel and the changes list on a 1366×768 screen.
 */
function BehaviorPanel({ b, onSelect }: { b: HistoryBehavior; onSelect: (id: string) => void }) {
  const c = b.coverage;
  return (
    <Panel
      className="shrink-0"
      title="Comportamiento destacado"
      bodyClassName="flex flex-col gap-1.5 px-3 pb-3"
    >
      {!b.representative && (
        <Banner tone="warning" compact>
          Basado en <span className="tabular font-semibold">{formatHours(b.recordedMs)}</span>{" "}
          de <span className="tabular">{formatHours(b.expectedMs)}</span> máquina-hora de estado
          registradas; no representa todo el periodo.
        </Banner>
      )}
      <ShareSection title="Mayor proporción de Fault" r={b.fault} onSelect={onSelect} />
      <section>
        <h3 className="text-xs font-semibold text-ink">Menor cobertura de registro de estado</h3>
        {c.kind === "uniform" ? (
          <p className="text-xs text-ink-3">
            {c.machines === 1 ? "La única con registro: " : `Todas (${c.machines} con registro): `}
            <span className="tabular font-semibold text-ink">{c.pct} %</span> del periodo, sin
            diferencias que ordenar.
          </p>
        ) : (
          <RankList
            items={c.lowest}
            tiedBeyond={c.tiedBeyond}
            detail={(x) => `${formatHours(x.ms)} de ${formatHours(b.windowMs)} del periodo`}
            onSelect={onSelect}
          />
        )}
      </section>
      <p className="text-xs leading-snug text-ink-3">
        % = tiempo en Fault ÷ tiempo registrado de esa máquina; solo se comparan las que tienen
        ≥ {Math.round(COMPARABLE_MIN_SHARE * 100)} % del registro de la mejor cubierta
        {b.notComparable > 0 && ` (${b.notComparable} con menos, fuera)`}.
        {b.withoutData > 0 && ` ${b.withoutData} sin ningún registro de estado, fuera.`} No indica
        causas.
      </p>
    </Panel>
  );
}

/** One status ranking: swatch + title, then up to three machines or a plain "none". */
function ShareSection({
  title,
  r,
  onSelect,
}: {
  title: string;
  r: ShareRanking;
  onSelect: (id: string) => void;
}) {
  const style = statusStyle(r.code);
  return (
    <section>
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        <span
          aria-hidden
          className="h-2.5 w-2.5 rounded-[2px]"
          style={{ background: style.color }}
        />
        {title}
      </h3>
      {r.top.length === 0 ? (
        <p className="text-xs text-ink-3">
          Ninguna de las {r.compared} máquinas comparadas registró {style.label}.
        </p>
      ) : (
        <RankList
          items={r.top}
          tiedBeyond={r.tiedBeyond}
          detail={(x) => `de ${formatHours(x.recordedMs)} con registro`}
          onSelect={onSelect}
        />
      )}
    </section>
  );
}

/** Machine (selects it, like the changes list) · percent · the recorded time behind it. */
function RankList({
  items,
  tiedBeyond,
  detail,
  onSelect,
}: {
  items: RankedMachine[];
  tiedBeyond: number;
  detail: (x: RankedMachine) => string;
  onSelect: (id: string) => void;
}) {
  return (
    <ul className="text-xs">
      {items.map((x) => (
        <li
          key={x.id}
          className="tabular grid grid-cols-[6rem_3rem_minmax(0,1fr)] items-baseline gap-2"
        >
          <button
            type="button"
            onClick={() => onSelect(x.id)}
            className="truncate text-left font-mono text-[11.5px] font-semibold text-accent underline-offset-2 hover:underline"
          >
            {x.name}
          </button>
          <span className="text-right font-semibold text-ink">{x.pct} %</span>
          <span className="truncate text-ink-3">{detail(x)}</span>
        </li>
      ))}
      {tiedBeyond > 0 && (
        <li className="text-ink-3">
          y {tiedBeyond} más con {items.at(-1)!.pct} %
        </li>
      )}
    </ul>
  );
}

/**
 * Part / mold changes, newest first. Sized to its content: a few changes take a few lines, many
 * scroll inside a bounded list (the aside never gives it the whole column).
 */
function ChangesList({
  title,
  items,
  incomplete,
  fmt,
  onSelect,
}: {
  title: string;
  items: { machine: string | null; id?: string; change: PartChange }[];
  /** The state record has gaps: a change during them can't be seen (none ≠ no record). */
  incomplete: boolean;
  fmt: TimeFormat;
  onSelect?: (id: string) => void;
}) {
  const hasGap = items.some((i) => i.change.gapSince !== null);
  return (
    // basis = content (few changes → a few lines); shrinks down to ~2 lines when the aside is
    // short, the list then scrolls inside (max height too, for long lists on tall screens)
    <Panel
      title={title}
      className="min-h-24 shrink"
      bodyClassName="flex min-h-0 flex-col px-3 pb-3"
    >
      {items.length === 0 ? (
        <div className="min-h-0 shrink relative overflow-y-auto">
          <EmptyState icon={History}>
            Ningún cambio de parte o molde registrado en el periodo.
            {incomplete && (
              <>
                {" "}
                <span className="font-semibold text-warn">Registro incompleto</span>: un cambio
                ocurrido durante el tiempo sin registro no se ve, así que no tener cambios
                registrados no significa que no los hubo.
              </>
            )}
          </EmptyState>
        </div>
      ) : (
        <ul className="max-h-[min(20rem,40dvh)] min-h-0 shrink relative overflow-y-auto text-xs">
          {items.map(({ machine, id, change: c }) => (
            // by id: two Symphony entries can share a name
            <li
              key={`${id ?? machine}-${c.at}`}
              className="border-b border-line py-1 last:border-0"
            >
              <p className="tabular flex items-baseline gap-2 whitespace-nowrap">
                {machine && (
                  <button
                    type="button"
                    onClick={() => onSelect?.(id ?? machine)}
                    className="font-mono text-[11.5px] font-semibold text-accent underline-offset-2 hover:underline"
                  >
                    {machine}
                  </button>
                )}
                {c.gapSince === null ? (
                  <span className="font-mono font-semibold text-ink">{fmt.dateTime(c.at)}</span>
                ) : (
                  <span className="font-mono font-semibold text-warn">
                    entre {fmt.dateTime(c.gapSince)} y {fmt.dateTime(c.at)}
                  </span>
                )}
              </p>
              <p className="truncate">
                <span className={table.mono}>{c.fromPart}</span> →{" "}
                <b className={table.mono}>{c.toPart}</b>
                {c.fromDie !== c.toDie && (
                  <span className="text-ink-3">
                    {" "}
                    · molde <span className="font-mono">{c.fromDie ?? "—"}</span> →{" "}
                    <span className="font-mono">{c.toDie ?? "—"}</span>
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {hasGap && (
        <p className="mt-1 shrink-0 text-xs text-ink-3">
          <span className="font-semibold text-warn">En ámbar</span>: pasó mientras no había datos;
          solo se sabe que fue entre esas dos fechas.
        </p>
      )}
      {items.length > 0 && incomplete && (
        <p className="mt-1 shrink-0 text-xs text-ink-3">
          Solo los registrados: durante el tiempo sin registro pudo haber otros.
        </p>
      )}
    </Panel>
  );
}

type TimeFormat = {
  dateTime: (t: number) => string;
  hour: (t: number) => string;
  day: (t: number) => string;
};

function timeFormat(timeZone: string): TimeFormat {
  const dt = new Intl.DateTimeFormat("es-MX", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const hr = new Intl.DateTimeFormat("es-MX", { timeZone, hour: "numeric", hourCycle: "h23" });
  const day = new Intl.DateTimeFormat("es-MX", { timeZone, weekday: "short", day: "2-digit" });
  return {
    dateTime: (t) => dt.format(t),
    hour: (t) => String(Number(hr.format(t)) || 24), // 1…24, midnight = 24 (as hourLabel)
    day: (t) => day.format(t),
  };
}

function group<T>(items: T[], key: (x: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const x of items) {
    const k = key(x);
    const list = map.get(k);
    if (list) list.push(x);
    else map.set(k, [x]);
  }
  return map;
}

function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(min % 60).padStart(2, "0")}`;
}
