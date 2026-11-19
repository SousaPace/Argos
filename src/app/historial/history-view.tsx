"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  collectionGaps,
  machineTimeline,
  type MachineTimeline,
  type PartChange,
  type StateRow,
} from "@/history/timeline";
import { RANGES, type RangeKey } from "@/history/timeline-ranges";
import { STATUS_CODES, statusStyle } from "@/symphony/status";
import { BarChart, Swatch, GOOD, SCRAP } from "@/ui/charts";
import { formatQty } from "@/ui/format";
import { hourlyTotals } from "@/metrics/hourly";
import { captureLevel } from "@/metrics/quality";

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

const TABLE_COLS =
  "grid grid-cols-[4.5rem_minmax(0,1.3fr)_5rem_6.5rem_minmax(0,2fr)_4.5rem] items-center gap-x-3";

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

  return (
    <div className="grid h-[calc(100dvh-4rem)] min-h-[32rem] grid-cols-[1fr_30rem] gap-3">
      <section className="flex min-h-0 flex-col rounded border-2 border-ink bg-panel p-2">
        <header className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="text-lg font-black">Historial de máquinas</h1>
          <nav className="flex overflow-hidden rounded border border-ink text-xs font-bold">
            {(Object.keys(RANGES) as RangeKey[]).map((k) => (
              <Link
                key={k}
                href={`/historial?rango=${k}`}
                className={k === range ? "bg-ink px-2 py-0.5 text-white" : "bg-panel px-2 py-0.5"}
              >
                Últimas {RANGES[k].label}
              </Link>
            ))}
          </nav>
          <p className="text-xs text-ink-3">
            {fmt.dateTime(from)} → {fmt.dateTime(to)} · clic en una máquina para ver su detalle
          </p>
        </header>
        {gaps.length > 0 && (
          <p className="mb-1 rounded bg-warn-bg px-2 py-1 text-xs text-warn">
            <b>Sin registro de estado</b>{" "}
            {gaps.map((g) => `${fmt.dateTime(g.from)} → ${fmt.dateTime(g.to)}`).join(" · ")}: el
            recolector no estaba corriendo, así que esas horas no cuentan en &quot;Cómo pasó el
            tiempo&quot;. Los disparos sí se recuperan, pero solo de las últimas 24 h antes de que
            volviera a correr.
          </p>
        )}
        <div
          className={`${TABLE_COLS} border-b-2 border-ink px-1 pb-0.5 text-xs font-bold text-ink-3`}
        >
          <span>Máquina</span>
          <span>Qué corrió</span>
          <span className="text-right">Disparos</span>
          <span className="text-right">Scrap</span>
          <span>Cómo pasó el tiempo (con datos)</span>
          <span className="text-right">Cambios</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {summaries.map((s) => (
            <MachineRow
              key={s.id}
              s={s}
              selected={selected === s.id}
              onClick={() => setSelected(selected === s.id ? null : s.id)}
            />
          ))}
        </div>
        <StatusLegend />
      </section>
      <aside className="flex min-h-0 flex-col gap-2 overflow-hidden">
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
          <PlantChanges summaries={summaries} plant={plant} fmt={fmt} onSelect={setSelected} />
        )}
      </aside>
    </div>
  );
}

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
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={noData}
      aria-pressed={selected}
      className={`${TABLE_COLS} min-h-4 flex-1 border-b border-line px-1 text-left text-xs ${
        selected ? "bg-ink text-white" : "enabled:hover:bg-canvas"
      }`}
    >
      <span className="truncate font-black" title={s.note ? `${s.name}: ${s.note}` : s.name}>
        {s.name}
      </span>
      {noData ? (
        <span className="col-span-5 text-ink-3">
          {s.note ? `${s.note} · ` : ""}
          {s.ser ? "sin datos en el periodo" : "sin captura (no es cero)"}
        </span>
      ) : (
        <>
          <span className="truncate tabular-nums" title={parts.join(", ")}>
            {s.note && (
              <span className={`mr-1 font-bold ${selected ? "" : "text-warn"}`}>{s.note} ·</span>
            )}
            {last?.part ?? <span className="text-ink-3">—</span>}
            {parts.length > 1 && (
              <span className={selected ? "" : "text-ink-3"}> +{parts.length - 1} más</span>
            )}
          </span>
          <span className="text-right font-bold tabular-nums">
            {s.hours.length ? formatQty(s.shots) : "—"}
          </span>
          <span className="text-right tabular-nums">
            {s.scrapShots > 0 ? (
              <>
                {formatQty(s.scrap)}{" "}
                <span className={selected ? "" : "text-ink-3"}>
                  ({Math.round((s.scrap / s.scrapShots) * 100)} %)
                </span>
              </>
            ) : (
              "—"
            )}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <ShareBar shares={shares} />
            <span className="w-48 shrink-0 truncate tabular-nums">
              {shares
                .slice(0, 2)
                .map((x) => `${x.label} ${x.pct} %`)
                .join(" · ")}
            </span>
          </span>
          <span className="text-right tabular-nums">
            {t!.changes.length || <span className={selected ? "" : "text-ink-3"}>—</span>}
          </span>
        </>
      )}
    </button>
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

function ShareBar({ shares }: { shares: ReturnType<typeof statusShares> }) {
  const total = shares.reduce((a, x) => a + x.ms, 0);
  return (
    <span className="flex h-3 min-w-0 flex-1 overflow-hidden rounded-sm border border-ink">
      {shares.map((x) => (
        <span
          key={x.code}
          style={{ width: `${(x.ms / total) * 100}%`, background: x.color }}
          title={`${x.label}: ${x.pct} % (${duration(x.ms)})`}
        />
      ))}
    </span>
  );
}

function StatusLegend() {
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-3">
      {STATUS_CODES.map((code) => (
        <Swatch key={code} color={statusStyle(code).color} label={statusStyle(code).label} />
      ))}
      <span>· estados de la pantalla DCM</span>
    </p>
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
      <section className="shrink-0 rounded border-2 border-ink bg-panel p-2">
        <header className="mb-1 flex items-center">
          <h2 className="text-xl font-black">{s.name}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded border-2 border-ink bg-panel px-3 py-0.5 text-sm font-bold"
          >
            Ver toda la planta
          </button>
        </header>
        <h3 className="text-sm font-black">
          Disparos por {byDay ? "día" : "hora"} · {formatQty(s.shots)} en total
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
        <p className="flex justify-center gap-4 text-xs">
          <Swatch color={GOOD} label="Buenos" />
          <Swatch color={SCRAP} label="Scrap" />
        </p>
      </section>
      <section className="rounded border-2 border-ink bg-panel p-2">
        <h3 className="text-sm font-black">
          Cómo pasó el tiempo{" "}
          <span className="font-normal text-ink-3">
            · {duration(s.recordedMs)} con datos de {duration(to - from)}
          </span>
        </h3>
        <ul className="mt-1 grid grid-cols-2 gap-x-4 text-xs">
          {shares.map((x) => (
            <li key={x.code} className="flex items-center gap-1 tabular-nums">
              <Swatch color={x.color} label={x.label} />
              <span className="ml-auto font-bold">{x.pct} %</span>
              <span className="w-14 text-right text-ink-3">{duration(x.ms)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="min-h-0 rounded border-2 border-ink bg-panel p-2">
        <h3 className="mb-1 text-sm font-black">Qué corrió</h3>
        {t.runs.length === 0 ? (
          <p className="text-xs text-ink-3">Sin número de parte registrado en el periodo.</p>
        ) : (
          <ul className="text-xs">
            {t.runs
              .slice()
              .reverse()
              .map((r) => (
                <li key={r.from} className="border-b border-line py-0.5 last:border-0">
                  <p className="flex gap-2">
                    <span className="font-black tabular-nums">{r.part}</span>
                    <span className="truncate text-ink-3" title={r.partName ?? undefined}>
                      {r.partName}
                    </span>
                  </p>
                  <p className="text-ink-3 tabular-nums">
                    Molde {r.dieId ?? "—"} · {fmt.dateTime(r.from)} → {fmt.dateTime(r.to)}
                  </p>
                </li>
              ))}
          </ul>
        )}
      </section>
      <ChangesList
        title={`Cambios de parte (${t.changes.length})`}
        items={t.changes.map((change) => ({ machine: null, change }))}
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
  fmt,
  onSelect,
}: {
  summaries: MachineSummary[];
  plant: ReturnType<typeof hourlyTotals>;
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
  return (
    <>
      <section className="rounded border-2 border-ink bg-panel p-2">
        <h2 className="text-lg font-black">Toda la planta</h2>
        <div className="mt-1 grid grid-cols-3 gap-2">
          <Total
            label="Disparos"
            value={`${level === "completa" ? "" : "≥ "}${formatQty(value.shots)}`}
            sub={`captura ${pct(capture.coverage)}`}
          />
          <Total
            label="Scrap (Symphony)"
            value={formatQty(value.scrap)}
            sub={value.scrapRate !== null ? `${pct(value.scrapRate)} de los disparos` : undefined}
          />
          <Total label="Cambios de parte" value={String(items.length)} />
        </div>
        <p
          className={`mt-1 text-xs ${level === "completa" ? "text-ink-3" : "font-bold text-warn"}`}
        >
          Captura {level}: {formatQty(capture.capturedMachineHours)} de{" "}
          {formatQty(capture.expectedMachineHours)} máquina-hora esperadas ·{" "}
          {provenance.machines.length} máquinas de Symphony (incluye las que no están en el mapa).
          {level !== "completa" && " Los totales solo cuentan lo capturado: no son el total real."}
        </p>
        <p className="text-xs text-ink-3">
          Disparos, no piezas. «Scrap» es la clasificación de Symphony, aún sin confirmar como
          piezas rechazadas.
          {plant.issues.length > 0 && ` · ${plant.issues.length} anomalías de datos detectadas.`}
        </p>
      </section>
      <ChangesList
        title="Cambios de parte en el periodo"
        items={items}
        fmt={fmt}
        onSelect={onSelect}
      />
    </>
  );
}

function Total({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded bg-canvas px-2 py-1">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="text-lg font-black tabular-nums">{value}</p>
      {sub && <p className="text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

function ChangesList({
  title,
  items,
  fmt,
  onSelect,
}: {
  title: string;
  items: { machine: string | null; id?: string; change: PartChange }[];
  fmt: TimeFormat;
  onSelect?: (id: string) => void;
}) {
  const hasGap = items.some((i) => i.change.gapSince !== null);
  return (
    <section className="min-h-0 overflow-hidden rounded border-2 border-ink bg-panel p-2">
      <h3 className="mb-1 text-sm font-black">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-ink-3">Ningún cambio de parte o molde en el periodo.</p>
      ) : (
        <ul className="text-xs">
          {items.map(({ machine, id, change: c }) => (
            <li key={`${machine}-${c.at}`} className="border-b border-line py-0.5 last:border-0">
              <p className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
                {machine && (
                  <button
                    type="button"
                    onClick={() => onSelect?.(id ?? machine)}
                    className="font-black underline-offset-2 hover:underline"
                  >
                    {machine}
                  </button>
                )}
                {c.gapSince === null ? (
                  <span className="font-bold">{fmt.dateTime(c.at)}</span>
                ) : (
                  <span className="font-bold text-warn">
                    entre {fmt.dateTime(c.gapSince)} y {fmt.dateTime(c.at)}
                  </span>
                )}
              </p>
              <p className="truncate tabular-nums">
                {c.fromPart} → <b>{c.toPart}</b>
                {c.fromDie !== c.toDie && (
                  <span className="text-ink-3">
                    {" "}
                    · molde {c.fromDie ?? "—"} → {c.toDie ?? "—"}
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {hasGap && (
        <p className="mt-1 text-xs text-ink-3">
          <span className="font-bold text-warn">Naranja</span>: pasó mientras no había datos; solo
          se sabe que fue entre esas dos fechas.
        </p>
      )}
    </section>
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
