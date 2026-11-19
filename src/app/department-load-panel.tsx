"use client";

import { departmentLoad } from "@/atlas/department-load";
import type { PartRoutes } from "@/atlas/part-route";
import { formatQty } from "@/ui/format";
import type { RunningMachine } from "@/symphony/production";

const COLS = "grid grid-cols-[3.75rem_minmax(0,1fr)_2.5rem_3.5rem_4rem] items-baseline gap-x-2";

/**
 * Expected load per department: the departments the machines running now will send material to,
 * following the current Atlas route of the part each one runs (see @/atlas/department-load).
 */
export function DepartmentLoadPanel({
  running,
  routes,
}: {
  running: RunningMachine[];
  routes: PartRoutes;
}) {
  const { departments, withoutRoute } = departmentLoad(running, routes);
  return (
    <section className="shrink-0 rounded border-2 border-ink bg-panel p-2">
      <h2
        className="mb-1 truncate text-sm font-black"
        title={`Lo que corre ahora, según su ruta en ATLAS · en disparos, no piezas.\n— = procesos sin departamento en el catálogo · Disp./h = disparos de la última hora · Hoy = desde las 00:00.${
          withoutRoute.length ? `\nSin ruta en ATLAS (no cuentan): ${withoutRoute.join(", ")}.` : ""
        }`}
      >
        Carga esperada por departamento{" "}
        <span
          aria-hidden
          className="ml-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-ink-3 align-middle text-[0.6rem] font-bold text-ink-3"
        >
          i
        </span>
        <span className="font-normal text-ink-3"> · según rutas ATLAS, en disparos</span>
      </h2>
      {departments.length === 0 ? (
        <p className="text-xs text-ink-3">Ninguna máquina corriendo con ruta en ATLAS.</p>
      ) : (
        <ul className="text-xs">
          <li className={`${COLS} border-b border-line pb-0.5 text-ink-3`}>
            <span>Depto.</span>
            <span>Procesos</span>
            <span className="text-right">Máq.</span>
            <span className="text-right">Disp./h</span>
            <span className="text-right">Hoy</span>
          </li>
          {departments.map((d) => {
            const processes = d.processes.map((p) => p.name ?? p.code).join(" · ");
            return (
              <li
                key={d.department ?? "none"}
                className={`${COLS} py-px tabular-nums`}
                title={`${d.department === null ? "Procesos sin departamento en el catálogo" : `Departamento ${d.department}`}\nProcesos: ${d.processes
                  .map((p) => `${p.code}${p.name ? ` ${p.name}` : ""}`)
                  .join(
                    ", ",
                  )}\nMáquinas: ${d.machines.join(", ")}\nNúmeros de parte: ${d.parts.join(", ")}`}
              >
                <span className={`font-black ${d.department === null ? "text-ink-3" : ""}`}>
                  {d.department ?? "—"}
                </span>
                <span className="truncate">{processes}</span>
                <span className="text-right">{d.machines.length}</span>
                <span className="text-right font-bold">{formatQty(d.shotsLastHour)}</span>
                <span className="text-right">{formatQty(d.shotsToday)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
