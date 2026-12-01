"use client";

import { departmentLoad } from "@/atlas/department-load";
import type { PartRoutes } from "@/atlas/part-route";
import { Info } from "lucide-react";
import { formatQty } from "@/ui/format";
import { EmptyState, Panel, table } from "@/ui/kit";
import type { RunningMachine } from "@/symphony/production";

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
  const help = `Carga esperada, no producción confirmada: lo que corre ahora, según la ruta en ATLAS de su número de parte · en disparos, no piezas.\n— = procesos sin departamento en el catálogo · Disp./h = disparos de la última hora · Hoy = desde las 00:00.${
    withoutRoute.length ? `\nSin ruta en ATLAS (no cuentan): ${withoutRoute.join(", ")}.` : ""
  }`;
  return (
    <Panel
      dense
      className="shrink-0"
      title={
        <span className="flex items-center gap-1 truncate" title={help}>
          Carga esperada por departamento
          <Info size={13} aria-hidden className="shrink-0 text-ink-3" />
          <span className="truncate text-xs font-normal text-ink-3">
            · según rutas ATLAS, no producción confirmada · disparos
          </span>
        </span>
      }
      bodyClassName="px-3 pb-1.5"
    >
      {departments.length === 0 ? (
        <EmptyState>Ninguna máquina corriendo con ruta en ATLAS.</EmptyState>
      ) : (
        <div className="overflow-hidden rounded-control border border-line">
          <table className={`${table.table} table-fixed`}>
            <colgroup>
              <col className="w-[3.75rem]" />
              <col />
              <col className="w-[2.75rem]" />
              <col className="w-[3.75rem]" />
              <col className="w-[4.25rem]" />
            </colgroup>
            <thead className={table.thead}>
              <tr>
                <th
                  className={`${table.th} py-0.5!`}
                  title="Departamento del catálogo de operaciones de ATLAS (— = procesos sin departamento)"
                >
                  Depto.
                </th>
                <th
                  className={`${table.th} py-0.5!`}
                  title="Procesos de la ruta ATLAS que caen en ese departamento"
                >
                  Procesos
                </th>
                <th
                  className={`${table.thNum} py-0.5!`}
                  title="Máquinas corriendo ahora cuya pieza pasa por ese departamento"
                >
                  Máq.
                </th>
                <th
                  className={`${table.thNum} py-0.5!`}
                  title="Disparos de la última hora de esas máquinas (disparos, no piezas)"
                >
                  Disp./h
                </th>
                <th
                  className={`${table.thNum} py-0.5!`}
                  title="Disparos de hoy desde las 00:00 de esas máquinas (disparos, no piezas)"
                >
                  Hoy
                </th>
              </tr>
            </thead>
            <tbody>
              {departments.map((d) => {
                const processes = d.processes.map((p) => p.name ?? p.code).join(" · ");
                return (
                  <tr
                    key={d.department ?? "none"}
                    className={table.tr}
                    title={`${d.department === null ? "Procesos sin departamento en el catálogo" : `Departamento ${d.department}`}\nProcesos: ${d.processes
                      .map((p) => `${p.code}${p.name ? ` ${p.name}` : ""}`)
                      .join(
                        ", ",
                      )}\nMáquinas: ${d.machines.join(", ")}\nNúmeros de parte: ${d.parts.join(", ")}`}
                  >
                    <td
                      className={`${table.td} py-0.5! font-semibold ${d.department === null ? "text-ink-3" : ""}`}
                    >
                      {d.department ?? "—"}
                    </td>
                    <td className={`${table.td} truncate py-0.5!`} title={processes}>
                      {processes}
                    </td>
                    <td className={`${table.tdNum} py-0.5!`}>{d.machines.length}</td>
                    <td className={`${table.tdNum} py-0.5! font-semibold`}>
                      {formatQty(d.shotsLastHour)}
                    </td>
                    <td className={`${table.tdNum} py-0.5!`}>{formatQty(d.shotsToday)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
