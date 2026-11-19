"use client";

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
    <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded border-2 border-ink bg-panel p-3">
      <header className="flex items-start gap-2">
        <div>
          <h2 className="text-xl font-black">
            {area ? "Área" : "Rack"} {rack.name}
          </h2>
          <p className="flex flex-wrap gap-x-2 text-xs text-ink-3">
            {rack.sides.map((side) => {
              const z = zoneOf(rack.name, side);
              return (
                <span key={side} className="inline-flex items-center gap-1 font-bold text-ink">
                  <span
                    className="inline-block size-2.5 rounded-sm"
                    style={{ background: z?.color ?? "#64748b" }}
                  />
                  {area ? "" : `${side}: `}
                  {z?.label ?? "función sin definir"}
                </span>
              );
            })}
            <span>· captura manual (/almacen), no viene de Atlas</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded border-2 border-ink px-3 py-1 font-bold"
        >
          Cerrar
        </button>
      </header>
      <div className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            area
              ? ["Cajas · capacidad sin definir", s.total]
              : [`Ocupación · ${pct} %`, `${s.total} / ${s.capacity}`],
            ["FG", s.fg],
            ["WIP", s.wip],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="rounded border-2 border-ink px-2 py-1">
            <p className="text-xs font-semibold text-ink-3">{label}</p>
            <p className="text-2xl font-black tabular-nums">{n}</p>
          </div>
        ))}
      </div>
      {s.bySide.map((side) => (
        <section key={side.side} className="rounded border-2 border-ink p-2">
          <h3 className="mb-1 font-black">
            {area
              ? `${side.total} cajas`
              : `Lado ${side.side} · ${side.total} de ${side.capacity} cajas (${Math.round(
                  (side.total / side.capacity) * 100,
                )} %)`}
            {side.fullPositions.length > 0 && (
              <span className="ml-2 text-xs font-bold text-hold">
                llenas: {side.fullPositions.map((p) => `${side.side}${p}`).join(", ")}
              </span>
            )}
          </h3>
          {side.parts.length === 0 ? (
            <p className="text-xs text-ink-3">Vacío.</p>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-left text-ink-3">
                <tr>
                  <th>Número de pieza</th>
                  {!area && <th>Posiciones</th>}
                  <th className="text-right">FG</th>
                  <th className="text-right">WIP</th>
                  <th className="pl-3">Shop orders</th>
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
                    <tr key={p.partNumber} className="border-t border-line align-top">
                      <td className="py-0.5 font-bold">
                        {p.partNumber}
                        {steps.length > 0 && (
                          <span className="block font-normal text-warn">
                            WIP en: {steps.join(", ")}
                          </span>
                        )}
                      </td>
                      {!area && (
                        <td className="tabular-nums">
                          {[...new Set(these.map((b) => b.position))]
                            .sort((a, b) => (a ?? 0) - (b ?? 0))
                            .map((n) => `${side.side}${n ?? "?"}`)
                            .join(", ")}
                        </td>
                      )}
                      <td className="text-right font-bold tabular-nums">{p.fg || "—"}</td>
                      <td className="text-right font-bold tabular-nums">{p.wip || "—"}</td>
                      <td className="pl-3">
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
        <section className="rounded border-2 border-warn bg-warn-bg p-2 text-xs">
          <h3 className="mb-1 font-black text-warn">
            ⚠ {wrong.length} caja{wrong.length === 1 ? "" : "s"} fuera de su zona
          </h3>
          <ul>
            {wrong.map((b) => (
              <li key={b.id}>
                <b>#{b.id}</b> {b.partNumber ?? UNKNOWN_PART} · {loc(b)} · {misplaced(b)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {incomplete.length > 0 && (
        <section className="rounded border-2 border-warn bg-warn-bg p-2 text-xs">
          <h3 className="mb-1 font-black text-warn">
            ⚠ {incomplete.length} caja{incomplete.length === 1 ? "" : "s"} con datos incompletos
          </h3>
          <ul>
            {incomplete.map((b) => (
              <li key={b.id}>
                <b>#{b.id}</b> {b.kind} {b.partNumber ?? UNKNOWN_PART} · {loc(b)} · falta:{" "}
                {missingFields(b).join(", ")}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
