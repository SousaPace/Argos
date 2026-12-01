"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BarChart, Donut, Swatch, GOOD, SCRAP, dayLabel, hourLabel } from "@/ui/charts";
import { X } from "lucide-react";
import { formatQty } from "@/ui/format";
import { StatusBadge, btnSecondary, segItem, segmented } from "@/ui/kit";
import { STATUS } from "@/ui/tokens";
import { modeName, statusStyle, type MachineStatus } from "@/symphony/status";
import type { ScrapAlert } from "@/symphony/scrap-alert";
import { SCRAP_CAUSE_RATE, type ScrapCause } from "@/symphony/scrap-cause";
import { shiftCounts, shiftLabel, type ShiftCount } from "@/symphony/shifts";

/**
 * What the die cast monitoring screen shows when a machine is opened (its detail panel): machine,
 * die/part, past hour performance, shots made (hourly / daily) and shot counts by shift. Same
 * data and same math as that screen; colors for good/scrap shots copied from it. Laid out as a
 * side drawer in place of the map's panel, so it never covers the map.
 */

export function MachineDetail({
  name,
  status,
  scrap,
  cause,
  hour,
  timeZone,
  onClose,
}: {
  name: string;
  status: MachineStatus;
  /** Current shift's scrap when it crosses the plant's alert rule. */
  scrap: ScrapAlert | null;
  /** Why the scrap: only when this shift's scrap is over 50 % (null otherwise or unreadable). */
  cause: ScrapCause | null;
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
  // the scrap box takes room: everything else gets smaller so the drawer still fits one screen
  const compact = cause !== null;
  const drawer = useRef<HTMLElement>(null);
  const whyLevel = useFittingLevel(drawer, cause ? JSON.stringify(cause) : "");

  return (
    <aside
      ref={drawer}
      aria-label={`${name}: detalle`}
      className="flex min-h-0 flex-col gap-2 relative overflow-y-auto rounded-card border border-line bg-canvas p-2 shadow-card"
    >
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-ink">{name}</h2>
        <StatusBadge color={s.color} ink={s.ink} className="px-2 text-xs">
          {s.label} · {modeName(status.mode)}
        </StatusBadge>
        {scrap && (
          <StatusBadge
            color={STATUS.fault.color}
            ink={STATUS.fault.ink}
            className="tabular px-2 text-xs"
            title={`Scrap alto este turno: ${formatQty(scrap.scrap)} de ${formatQty(scrap.total)} disparos`}
          >
            SCRAP {Math.round(scrap.rate * 100)} %
          </StatusBadge>
        )}
        <button type="button" onClick={onClose} className={`${btnSecondary} ml-auto`}>
          <X size={14} aria-hidden />
          Cerrar
        </button>
      </header>
      <p className="-mt-1 text-xs text-ink-3">Pantalla DCM, en vivo · se actualiza cada 15 s</p>
      {cause && <ScrapWhy cause={cause} level={whyLevel} />}

      <div className="grid grid-cols-2 gap-2">
        <Fields
          title="Máquina"
          rows={[
            ["Serial", status.ser],
            ["Marca", d.make],
            ["Modelo", d.model],
            ["Estado", s.label],
            ["Modo", modeName(status.mode)],
            ["Último disparo", status.lastShot ? formatDateTime(status.lastShot, timeZone) : null],
            ["Ciclo", `${status.cycleTime.toFixed(1)} s`],
            ["Contador", formatQty(d.shotCount)],
          ]}
        />
        <Fields
          // OK / out of process limit / faulted is Symphony's PROCESS status, not its scrap
          // classification (audit 2026-10-29: the two do not match).
          title="Última hora · proceso"
          rows={[
            ["Ciclo promedio", `${d.avgCycleTime.toFixed(1)} s`],
            ["Posibles / h", formatQty(potential)],
            ["Estándar / h", d.standardPerHour > 0 ? d.standardPerHour.toFixed(1) : null],
            ["Reales / h", formatQty(d.ok + d.outOfProcess + d.faulted)],
            ["Desempeño", `${(status.perf * 100).toFixed(1)} %`],
            ["OK", formatQty(d.ok)],
            ["Fuera de límite", formatQty(d.outOfProcess)],
            ["Con falla", formatQty(d.faulted)],
          ]}
        />
      </div>
      <Fields
        columns={compact ? 2 : 1}
        title="Molde / parte"
        rows={[
          ["Molde", d.dieId],
          ["Número de parte", status.part],
          ["Nombre de parte", status.partName],
          ["Cliente", d.customer],
        ]}
      />

      <div className={CARD}>
        <ShotsChart status={status} hour={hour} timeZone={timeZone} height={compact ? 120 : 165} />
      </div>
      <section className={CARD}>
        <h3 className="text-center text-sm font-semibold text-ink">Disparos por turno</h3>
        <div className="grid grid-cols-2 gap-2">
          <ShiftDonut title="Turno anterior" count={last} small={compact} />
          <ShiftDonut title="Este turno" count={current} small={compact} />
        </div>
        <p className="mt-1 flex justify-center gap-4 text-xs text-ink-3">
          <Swatch color={GOOD} label="Buenos" />
          <Swatch color={SCRAP} label="Scrap" />
        </p>
      </section>
    </aside>
  );
}

/** White card with a 1px border: every block of the drawer. */
const CARD = "rounded-card border border-line bg-panel p-2 shadow-card";

/** Detail levels of "¿Por qué el scrap?": the most that fits wins (3 = everything). */
type WhyLevel = 1 | 2 | 3;

/**
 * Picks the most detailed "¿Por qué el scrap?" that keeps the drawer inside the screen: renders
 * level 3, steps down while the drawer overflows, and starts over when the window or the cause
 * changes (the plant's rule: everything on one screen, no scrolling).
 */
function useFittingLevel(box: React.RefObject<HTMLElement | null>, key: string): WhyLevel {
  const [state, setState] = useState<{ key: string; level: WhyLevel }>({ key, level: 3 });
  // a new cause (or a resize, below) starts from the most detailed level again
  if (state.key !== key) setState({ key, level: 3 });
  const level = state.key === key ? state.level : 3;
  useLayoutEffect(() => {
    const el = box.current;
    // measuring the drawer after layout (before paint) is what decides: no other way to know
    if (el && level > 1 && el.scrollHeight > el.clientHeight + 1)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ key, level: (level - 1) as WhyLevel });
  }, [box, key, level]);
  useEffect(() => {
    const reset = () => setState((s) => ({ ...s, level: 3 }));
    window.addEventListener("resize", reset);
    return () => window.removeEventListener("resize", reset);
  }, []);
  return level;
}

/** Each shot by what Symphony says about it, in the state palette's colors (OK / Process / Fault). */
const SHOT_KINDS = [
  { key: "ok", label: "OK", color: STATUS.ok.color },
  { key: "process", label: "fuera de proceso", color: STATUS.process.color },
  { key: "fault", label: "en falla", color: STATUS.fault.color },
  { key: "other", label: "estado no documentado", color: STATUS.noData.color },
] as const;

/**
 * "¿Por qué el scrap?": made in Fault vs parameters out of their limits, from the last shots.
 * `level` says how much fits (see useFittingLevel); what is left out goes to the tooltip.
 */
function ScrapWhy({ cause: c, level }: { cause: ScrapCause; level: WhyLevel }) {
  const fmt = (x: number | null, prec: number) => (x === null ? "—" : x.toFixed(prec));
  const counts = {
    ok: c.shots - c.scrapShots,
    process: c.processShots,
    fault: c.faultShots,
    other: c.otherShots,
  };
  const faultText =
    "En falla = disparo normal hecho con la máquina en Fault: revisar su alarma o señal de falla.";
  const processText = "Fuera de proceso = un parámetro del disparo pasó su límite en Symphony.";
  const help =
    `Últimos ${c.shots} disparos según Symphony; se muestra con scrap del turno arriba de ` +
    `${Math.round(SCRAP_CAUSE_RATE * 100)} %.\n${faultText}\n${processText}`;
  const params = level === 1 ? c.params.slice(0, 2) : c.params;
  return (
    <section
      className="rounded-r-control border-l-[3px] border-l-edge-critical bg-hold-bg px-2 py-1 text-xs leading-snug text-ink"
      title={help}
    >
      <p>
        <b className="text-hold">¿Por qué el scrap?</b>{" "}
        {c.kind !== "proceso" && (
          <>
            <b>por falla activa</b> {formatQty(c.faultShots)} de {formatQty(c.scrapShots)}
          </>
        )}
        {c.kind === "mixto" && " · "}
        {c.kind !== "falla" && (
          <>
            <b>fuera de proceso</b> {formatQty(c.processShots)} de {formatQty(c.scrapShots)}
          </>
        )}
        {c.kind === "falla" && c.params.length === 0 && " · el proceso no es la causa"}
        {level > 1 && <span className="text-ink-3"> · últimos {formatQty(c.shots)} disparos</span>}
      </p>

      {level > 1 && (
        <>
          {/* the last shots, by what Symphony says about each */}
          <div className="my-1 flex h-2.5 overflow-hidden rounded-badge">
            {SHOT_KINDS.map((k) =>
              counts[k.key] > 0 ? (
                <div
                  key={k.key}
                  style={{ flexGrow: counts[k.key], background: k.color }}
                  title={`${k.label}: ${counts[k.key]}`}
                />
              ) : null,
            )}
          </div>
          <p className="flex flex-wrap gap-x-3">
            {SHOT_KINDS.filter((k) => counts[k.key] > 0 || k.key !== "other").map((k) => (
              <span key={k.key} className="flex items-center gap-1">
                <span
                  className="inline-block size-2.5 rounded-sm"
                  style={{ background: k.color }}
                />
                {k.label} <b className="tabular">{formatQty(counts[k.key])}</b>
              </span>
            ))}
          </p>
        </>
      )}

      {level === 3 && (
        <>
          {c.kind !== "proceso" && <p className="mt-0.5">{faultText}</p>}
          {c.kind !== "falla" && <p className="mt-0.5">{processText}</p>}
        </>
      )}

      {params.length > 0 &&
        (level === 1 ? (
          params.map((p) => (
            <p key={p.id}>
              <b>
                {p.label} {p.direction}
              </b>{" "}
              en {formatQty(p.shots)}
              {p.alarm && " (pasa alarma)"} · típico {fmt(p.value, p.precision)}
              {p.warnLimit !== null && ` · adv. ${fmt(p.warnLimit, p.precision)}`}
              {p.alarmLimit !== null && ` · alarma ${fmt(p.alarmLimit, p.precision)}`}
            </p>
          ))
        ) : (
          <table className="mt-1 w-full">
            <thead className="text-[11px] text-ink-3">
              <tr className="border-b border-hold/20">
                <th className="text-left font-semibold">
                  {c.kind === "falla" ? "Además, fuera de límite" : "Parámetro fuera de límite"}
                </th>
                <th className="text-right font-semibold">Disparos</th>
                <th className="text-right font-semibold">Típico</th>
                <th className="text-right font-semibold">Advertencia</th>
                <th className="text-right font-semibold">Alarma</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {params.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">
                    {p.label} {p.direction}
                  </td>
                  <td className="text-right">{formatQty(p.shots)}</td>
                  <td
                    className={`text-right font-semibold ${p.alarm ? "text-hold" : ""}`}
                    title={p.alarm ? "En rojo: pasa el límite de alarma" : undefined}
                  >
                    {fmt(p.value, p.precision)}
                  </td>
                  <td className="text-right">{fmt(p.warnLimit, p.precision)}</td>
                  <td className="text-right">{fmt(p.alarmLimit, p.precision)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      {c.otherShots > 0 && level > 1 && (
        <p>{formatQty(c.otherShots)} disparos con un estado que Symphony no documenta.</p>
      )}
    </section>
  );
}

function Fields({
  title,
  rows,
  columns = 1,
}: {
  title: string;
  rows: [string, string | null][];
  /** Label/value pairs side by side (2 = half the height). */
  columns?: 1 | 2;
}) {
  return (
    <section className={CARD}>
      <h3 className="mb-1 text-sm font-semibold text-ink">{title}</h3>
      <dl
        className={`grid gap-x-2 text-xs ${
          columns === 2 ? "grid-cols-[auto_1fr_auto_1fr]" : "grid-cols-[auto_1fr]"
        }`}
      >
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="truncate text-ink-3">{label}</dt>
            <dd
              className={`tabular truncate text-right font-semibold ${value === null ? "text-ink-disabled" : "text-ink"}`}
              title={value ?? undefined}
            >
              {value ?? "N/A"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Shots made per hour (last 24) or per day (last 10), oldest on the left, like the screen. */
function ShotsChart({
  status,
  hour,
  timeZone,
  height,
}: {
  status: MachineStatus;
  hour: number;
  timeZone: string;
  /** Chart height in its own units (520 wide). */
  height: number;
}) {
  const [daily, setDaily] = useState(false);
  const d = status.detail;
  const shots = daily ? d.dailyShots : d.hourlyShots;
  const standard = Math.round(d.standardPerHour * 10) / 10;
  const bars = shots
    .map((total, ago) => {
      if (daily) {
        // the service sends no per-machine daily scrap (all zeros): totals only
        const label = dayLabel(ago, timeZone);
        const when = ago === 0 ? "hoy" : `hace ${ago} d`;
        return { label, value: total, title: `${label} (${when}): ${formatQty(total)} disparos` };
      }
      const scrap = d.hourlyScrap[ago] ?? 0;
      const label = hourLabel(hour, ago);
      const when = ago === 0 ? "hora actual" : `hace ${ago} h`;
      return {
        label,
        value: total - scrap,
        scrap,
        title: `${label} (${when}): ${formatQty(total)} disparos · ${formatQty(total - scrap)} buenos · ${formatQty(scrap)} scrap`,
      };
    })
    .reverse();

  return (
    <section>
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">Disparos realizados</h3>
        {daily && (
          <span className="text-xs text-ink-3">por día: total (sin desglose de scrap)</span>
        )}
        <div className={`${segmented} ml-auto`}>
          {[
            [false, "Por hora"],
            [true, "Por día"],
          ].map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setDaily(value as boolean)}
              aria-pressed={daily === value}
              className={segItem(daily === value)}
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>
      <BarChart
        bars={bars}
        height={height}
        labelSize={daily ? 11 : 9}
        ariaLabel="Disparos realizados"
        // Target = the machine's standard shots per hour in Symphony (only meaningful per hour:
        // a daily target would need the scheduled hours, which are not recorded).
        reference={
          !daily && standard > 0
            ? { value: standard, label: `meta (estándar) ${formatQty(standard)}/h` }
            : undefined
        }
      />
      {!daily && !(standard > 0) && (
        <p className="text-xs text-ink-3">Sin estándar en Symphony: no hay meta por hora.</p>
      )}
    </section>
  );
}

function ShiftDonut({
  title,
  count,
  small = false,
}: {
  title: string;
  count: ShiftCount;
  small?: boolean;
}) {
  return (
    <figure className="flex flex-col items-center">
      <figcaption className="text-center">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="block text-xs text-ink-3">{shiftLabel(count.shift)}</span>
      </figcaption>
      <Donut
        good={count.good}
        scrap={count.scrap}
        label="disparos"
        className={small ? "w-20" : "w-28"}
      />
      <p className="tabular text-xs text-ink">
        {formatQty(count.good)} buenos{count.scrap > 0 && ` · ${formatQty(count.scrap)} scrap`}
      </p>
    </figure>
  );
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
