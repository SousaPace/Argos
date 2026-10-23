"use client";

import { useEffect, useState } from "react";
import { BarChart, Donut, Swatch, GOOD, SCRAP, dayLabel, hourLabel } from "@/ui/charts";
import { formatQty } from "@/ui/format";
import { modeName, statusStyle, type MachineStatus } from "@/symphony/status";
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
    <aside
      aria-label={`${name}: detalle`}
      className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded border-2 border-ink bg-canvas p-2"
    >
      <header className="flex items-center gap-2">
        <h2 className="text-xl font-black">{name}</h2>
        <span
          className="rounded border border-ink px-2 text-sm font-bold"
          style={{ background: s.color, color: s.ink }}
        >
          {s.label} · {modeName(status.mode)}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded border-2 border-ink bg-panel px-3 py-1 text-sm font-bold"
        >
          Cerrar
        </button>
      </header>
      <p className="-mt-1 text-xs text-ink-3">Pantalla DCM, en vivo · se actualiza cada 15 s</p>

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
          title="Última hora"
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
        title="Molde / parte"
        rows={[
          ["Molde", d.dieId],
          ["Número de parte", status.part],
          ["Nombre de parte", status.partName],
          ["Cliente", d.customer],
        ]}
      />

      <div className="rounded border-2 border-ink bg-panel p-2">
        <ShotsChart status={status} hour={hour} timeZone={timeZone} />
      </div>
      <section className="rounded border-2 border-ink bg-panel p-2">
        <h3 className="text-center text-sm font-black">Disparos por turno</h3>
        <div className="grid grid-cols-2 gap-2">
          <ShiftDonut title="Turno anterior" count={last} />
          <ShiftDonut title="Este turno" count={current} />
        </div>
        <p className="mt-1 flex justify-center gap-4 text-xs">
          <Swatch color={GOOD} label="Buenos" />
          <Swatch color={SCRAP} label="Scrap" />
        </p>
      </section>
    </aside>
  );
}

function Fields({ title, rows }: { title: string; rows: [string, string | null][] }) {
  return (
    <section className="rounded border-2 border-ink bg-panel p-2">
      <h3 className="mb-1 text-sm font-black">{title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="truncate text-ink-3">{label}</dt>
            <dd className="truncate text-right font-bold tabular-nums" title={value ?? undefined}>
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
}: {
  status: MachineStatus;
  hour: number;
  timeZone: string;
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
        <h3 className="text-sm font-black">Disparos realizados</h3>
        {daily && (
          <span className="text-xs text-ink-3">por día: total (sin desglose de scrap)</span>
        )}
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
      <BarChart
        bars={bars}
        height={190}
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

function ShiftDonut({ title, count }: { title: string; count: ShiftCount }) {
  return (
    <figure className="flex flex-col items-center">
      <figcaption className="text-center">
        <span className="block text-sm font-black">{title}</span>
        <span className="block text-xs text-ink-3">{shiftLabel(count.shift)}</span>
      </figcaption>
      <Donut good={count.good} scrap={count.scrap} label="disparos" className="w-28" />
      <p className="text-xs">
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
