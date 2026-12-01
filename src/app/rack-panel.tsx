"use client";

import { X } from "lucide-react";
import { Banner, KpiCard, btnSecondary, table } from "@/ui/kit";
import { UI } from "@/ui/tokens";
import {
  UNKNOWN_PART,
  isArea,
  misplaced,
  missingFields,
  summarize,
  zoneOf,
  type Rack,
  type WarehouseBox,
} from "@/warehouse/racks";

/** What a warehouse rack holds: per side, per part number (FG / WIP), and every box. */
export function RackPanel({
  rack,
  boxes,
  onClose,
}: {
  rack: Rack;
  boxes: WarehouseBox[];
  onClose: () => void;
}) {
  const s = summarize(rack, boxes);
  const mine = boxes.filter((b) => b.rack === rack.name);
  const incomplete = mine.filter((b) => missingFields(b).length > 0);
  const pct = Math.round((s.total / s.capacity) * 100);
  // AD areas: one "side" (the area itself), no numbered positions, capacity not known yet
  const area = isArea(rack.name);
  const wrong = mine.filter((b) => misplaced(b));
  const loc = (b: WarehouseBox) => (area ? rack.name : `${b.side}${b.position ?? "?"}`);
  return (
    <aside className="flex min-h-0 flex-col gap-2 relative overflow-y-auto rounded-card border border-line bg-panel p-3 shadow-card">
      <header className="flex items-start gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">
            {area ? "Área" : "Rack"} {rack.name}
          </h2>
          <p className="flex flex-wrap gap-x-2 text-xs text-ink-3">
            {rack.sides.map((side) => {
              const z = zoneOf(rack.name, side);
              return (
                <span key={side} className="inline-flex items-center gap-1 font-semibold text-ink">
                  <span
                    aria-hidden
                    className="inline-block size-2.5 rounded-[2px]"
                    style={{ background: z?.color ?? UI.textSecondary }}
                  />
                  {area ? "" : `${side}: `}
                  {z?.label ?? "función sin definir"}
                </span>
              );
            })}
            <span>· captura manual (/almacen), no viene de Atlas</span>
          </p>
        </div>
        <button type="button" onClick={onClose} className={`${btnSecondary} ml-auto`}>
          <X size={14} aria-hidden />
          Cerrar
        </button>
      </header>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            area
              ? ["Cajas · capacidad sin definir", s.total]
              : [`Ocupación · ${pct} %`, `${s.total} / ${s.capacity}`],
            ["FG", s.fg],
            ["WIP", s.wip],
          ] as const
        ).map(([label, n]) => (
          <KpiCard key={label} size="md" label={label} value={n} />
        ))}
      </div>
      {s.bySide.map((side) => (
        <section key={side.side} className="rounded-card border border-line p-2">
          <h3 className="tabular mb-1 text-sm font-semibold text-ink">
            {area
              ? `${side.total} cajas`
              : `Lado ${side.side} · ${side.total} de ${side.capacity} cajas (${Math.round(
                  (side.total / side.capacity) * 100,
                )} %)`}
            {side.fullPositions.length > 0 && (
              <span className="ml-2 text-xs font-semibold text-hold">
                llenas: {side.fullPositions.map((p) => `${side.side}${p}`).join(", ")}
              </span>
            )}
          </h3>
          {side.parts.length === 0 ? (
            <p className="text-xs text-ink-3">Vacío.</p>
          ) : (
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>Número de pieza</th>
                  {!area && <th className={table.th}>Posiciones</th>}
                  <th className={table.thNum}>FG</th>
                  <th className={table.thNum}>WIP</th>
                  <th className={`${table.th} pl-3`}>Shop orders</th>
                </tr>
              </thead>
              <tbody>
                {side.parts.map((p) => {
                  const these = mine.filter(
                    (b) => b.side === side.side && (b.partNumber ?? UNKNOWN_PART) === p.partNumber,
                  );
                  const steps = [
                    ...new Set(
                      these
                        .filter((b) => b.kind === "WIP")
                        .map((b) =>
                          b.wipStepCode
                            ? `${b.wipStepSeq ? `${b.wipStepSeq}. ` : ""}${b.wipStepCode}`
                            : "paso no se sabe",
                        ),
                    ),
                  ];
                  return (
                    <tr key={p.partNumber} className={`${table.tr} align-top`}>
                      <td className={`${table.td} ${table.mono} font-semibold`}>
                        {p.partNumber}
                        {steps.length > 0 && (
                          <span className="block font-sans font-normal text-warn">
                            WIP en: {steps.join(", ")}
                          </span>
                        )}
                      </td>
                      {!area && (
                        <td className={`${table.td} tabular`}>
                          {[...new Set(these.map((b) => b.position))]
                            .sort((a, b) => (a ?? 0) - (b ?? 0))
                            .map((n) => `${side.side}${n ?? "?"}`)
                            .join(", ")}
                        </td>
                      )}
                      <td className={`${table.tdNum} font-semibold`}>{p.fg || "—"}</td>
                      <td className={`${table.tdNum} font-semibold`}>{p.wip || "—"}</td>
                      <td className={`${table.td} ${table.mono} pl-3`}>
                        {[
                          ...new Set(
                            these.map((b) => `${b.shopOrder ?? "¿?"} (${b.shopOrderDate ?? "¿?"})`),
                          ),
                        ].join(", ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      ))}
      {wrong.length > 0 && (
        <Banner tone="warning" compact>
          <h3 className="mb-0.5 font-semibold">
            {wrong.length} caja{wrong.length === 1 ? "" : "s"} fuera de su zona
          </h3>
          <ul className="text-ink">
            {wrong.map((b) => (
              <li key={b.id}>
                <b>#{b.id}</b> {b.partNumber ?? UNKNOWN_PART} · {loc(b)} · {misplaced(b)}
              </li>
            ))}
          </ul>
        </Banner>
      )}
      {incomplete.length > 0 && (
        <Banner tone="warning" compact>
          <h3 className="mb-0.5 font-semibold">
            {incomplete.length} caja{incomplete.length === 1 ? "" : "s"} con datos incompletos
          </h3>
          <ul className="text-ink">
            {incomplete.map((b) => (
              <li key={b.id}>
                <b>#{b.id}</b> {b.kind} {b.partNumber ?? UNKNOWN_PART} · {loc(b)} · falta:{" "}
                {missingFields(b).join(", ")}
              </li>
            ))}
          </ul>
        </Banner>
      )}
    </aside>
  );
}
