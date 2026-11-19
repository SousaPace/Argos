/**
 * Expected load per department: what the machines running right now send to each department,
 * following the current Atlas route of the part each one runs. A machine counts once per
 * department its route goes through (however many steps it has there), with its shots: the die
 * cast screen counts shots, not pieces (no cavities per die). Pure: client-safe.
 */
import { partKey, type PartRoutes } from "./part-route";
import type { RunningMachine } from "@/symphony/production";

export type DepartmentLoad = {
  /** null = processes without a department in the Atlas catalog. */
  department: number | null;
  processes: { code: string; name: string | null }[];
  machines: string[];
  parts: string[];
  shotsLastHour: number;
  shotsToday: number;
};

export function departmentLoad(
  running: RunningMachine[],
  routes: PartRoutes,
): { departments: DepartmentLoad[]; withoutRoute: string[] } {
  const byDept = new Map<number | null, DepartmentLoad>();
  const withoutRoute: string[] = [];
  for (const r of running) {
    const key = partKey(r.machine.part);
    const route = key ? routes[key] : undefined;
    if (!key || !route || route.steps.length === 0) {
      withoutRoute.push(r.machine.name);
      continue;
    }
    const counted = new Set<number | null>();
    for (const step of route.steps) {
      let d = byDept.get(step.department);
      if (!d) {
        d = {
          department: step.department,
          processes: [],
          machines: [],
          parts: [],
          shotsLastHour: 0,
          shotsToday: 0,
        };
        byDept.set(step.department, d);
      }
      if (!d.processes.some((p) => p.code === step.processCode))
        d.processes.push({ code: step.processCode, name: step.processName });
      if (counted.has(step.department)) continue;
      counted.add(step.department);
      d.machines.push(r.machine.name);
      if (!d.parts.includes(key)) d.parts.push(key);
      d.shotsLastHour += r.shotsLastHour;
      d.shotsToday += r.shotsToday;
    }
  }
  const departments = [...byDept.values()].sort((a, b) =>
    a.department === null ? 1 : b.department === null ? -1 : a.department - b.department,
  );
  return { departments, withoutRoute };
}
