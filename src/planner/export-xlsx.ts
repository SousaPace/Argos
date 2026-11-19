import ExcelJS from "exceljs";
import { DAY_MS, dayStart, weekDays } from "./calendar";
import { fmtDay, fmtWhen, workingSegments } from "./format";
import {
  SOURCE_LABEL,
  URGENCY_LABEL,
  type MachineRate,
  type MoldRate,
  type Planned,
  type PlannerOrder,
} from "./schedule";
import type { Run } from "./runs";

const HEAD: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: "FFFFFFFF" } },
  fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF12324F" } },
  alignment: { vertical: "middle", wrapText: true },
};

function sheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; width: number }[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columns;
  ws.getRow(1).eachCell((c) => (c.style = HEAD));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

/**
 * The plan as an Excel workbook: every planned order with its dates, the pieces each machine
 * makes each day of the chosen week, the orders without machine and the mold table.
 */
export async function plannerWorkbook(input: {
  plans: Map<string, Planned[]>;
  machines: string[];
  unassigned: PlannerOrder[];
  molds: MoldRate[];
  machineRates: MachineRate[];
  monday: string;
  today: string;
  /** What ran in the week (history of the monitoring service). */
  runs: Run[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "IRL Tracking · Planeador";

  const prog = sheet(wb, "Programa", [
    { header: "Máquina", width: 10 },
    { header: "Orden", width: 8 },
    { header: "Shop order", width: 12 },
    { header: "N° de pieza", width: 18 },
    { header: "Molde", width: 13 },
    { header: "Piezas", width: 10 },
    { header: "Pz/h", width: 8 },
    { header: "Cavidades", width: 10 },
    { header: "Tiros/h", width: 9 },
    { header: "Fuente del rate", width: 14 },
    { header: "Horas máquina", width: 10 },
    { header: "Inicia", width: 20 },
    { header: "Termina", width: 20 },
    { header: "Se necesita", width: 14 },
    { header: "Urgencia", width: 9 },
    { header: "Estado", width: 40 },
    { header: "Reparto", width: 9 },
    { header: "Nota", width: 50 },
  ]);
  for (const m of input.machines)
    for (const p of input.plans.get(m) ?? []) {
      const o = p.order;
      const row = prog.addRow([
        m,
        o.id,
        o.shopOrder ?? "",
        o.partNumber,
        o.dieId ?? "",
        o.quantity,
        p.rate ? Math.round(p.rate.piecesPerHour) : null,
        p.rate?.cavities ?? null,
        p.rate ? Math.round(p.rate.shotsPerHour * 10) / 10 : null,
        p.rate ? SOURCE_LABEL[p.rate.source] + (p.rate.onMachine ? " (máquina)" : "") : "",
        p.hours === null ? null : Math.round(p.hours * 10) / 10,
        p.start === null ? "" : fmtWhen(p.start),
        p.end === null ? "" : fmtWhen(p.end),
        o.dueDate ? fmtDay(o.dueDate) : "",
        URGENCY_LABEL[o.urgency],
        p.problem ?? (p.late ? "TARDE: termina después de la fecha requerida" : "A tiempo"),
        o.splitGroup ? `#${o.splitGroup}` : "",
        o.note ?? "",
      ]);
      if (p.late) row.getCell(16).font = { bold: true, color: { argb: "FFB3121B" } };
      if (p.problem) row.getCell(16).font = { bold: true, color: { argb: "FF8A4B00" } };
    }

  // pieces per machine per day of the week: the share of each order's run that falls on that day
  const days = weekDays(input.monday);
  const week = sheet(wb, `Semana ${input.monday}`, [
    { header: "Máquina", width: 10 },
    ...days.map((d) => ({ header: fmtDay(d), width: 12 })),
    { header: "Total semana", width: 12 },
  ]);
  for (const m of input.machines) {
    const perDay = days.map((d) => {
      const from = dayStart(d);
      const to = from + DAY_MS;
      return (input.plans.get(m) ?? []).reduce((sum, p) => {
        if (p.start === null || p.end === null || !p.rate) return sum;
        // only the working stretches of the run (Sunday does not produce)
        const overlap = workingSegments(p.start, p.end).reduce(
          (ms, [a, b]) => ms + Math.max(0, Math.min(b, to) - Math.max(a, from)),
          0,
        );
        return sum + (overlap / 3_600_000) * p.rate.piecesPerHour;
      }, 0);
    });
    const total = perDay.reduce((a, b) => a + b, 0);
    week.addRow([
      m,
      ...perDay.map((n) => (n ? Math.round(n) : null)),
      total ? Math.round(total) : null,
    ]);
  }

  const ran = sheet(wb, "Corrido", [
    { header: "Máquina", width: 10 },
    { header: "Estado", width: 12 },
    { header: "N° de pieza", width: 18 },
    { header: "Molde", width: 13 },
    { header: "Desde", width: 20 },
    { header: "Hasta", width: 20 },
    { header: "Disparos", width: 10 },
    { header: "Cavidades", width: 10 },
    { header: "Piezas", width: 10 },
    { header: "Nota", width: 45 },
  ]);
  for (const r of input.runs)
    ran.addRow([
      r.machine,
      r.status === "completado" ? "Completado" : "En curso",
      r.part ?? "",
      r.dieId ?? "",
      fmtWhen(r.start),
      fmtWhen(r.end),
      r.shots,
      r.cavities,
      r.pieces,
      r.dieId === null
        ? "Sin registro del molde montado: solo disparos"
        : r.pieces === null
          ? "Molde sin cavidades en la tabla: solo disparos"
          : "Piezas = disparos × cavidades (sin descontar scrap)",
    ]);

  const loose = sheet(wb, "Sin máquina", [
    { header: "Orden", width: 8 },
    { header: "Shop order", width: 12 },
    { header: "N° de pieza", width: 18 },
    { header: "Molde", width: 13 },
    { header: "Piezas", width: 10 },
    { header: "Se necesita", width: 14 },
    { header: "Urgencia", width: 9 },
    { header: "Nota", width: 50 },
  ]);
  for (const o of input.unassigned)
    loose.addRow([
      o.id,
      o.shopOrder ?? "",
      o.partNumber,
      o.dieId ?? "",
      o.quantity,
      o.dueDate ? fmtDay(o.dueDate) : "",
      URGENCY_LABEL[o.urgency],
      o.note ?? "",
    ]);

  const molds = sheet(wb, "Moldes", [
    { header: "Molde", width: 13 },
    { header: "N° de pieza", width: 40 },
    { header: "Cavidades", width: 10 },
    { header: "Tiros/h", width: 9 },
    { header: "Pz/h", width: 8 },
    { header: "Fuente", width: 10 },
    { header: "Rate por máquina", width: 50 },
    { header: "Nota", width: 50 },
  ]);
  const byDie = new Map<string, MachineRate[]>();
  for (const r of input.machineRates) byDie.set(r.dieId, [...(byDie.get(r.dieId) ?? []), r]);
  for (const m of input.molds)
    molds.addRow([
      m.dieId,
      m.partNumbers.join(", "),
      m.cavities,
      m.shotsPerHour,
      m.cavities && m.shotsPerHour ? Math.round(m.cavities * m.shotsPerHour) : null,
      SOURCE_LABEL[m.source],
      (byDie.get(m.dieId) ?? [])
        .map(
          (r) =>
            `${r.machine}: ${Math.round(r.cavities * r.shotsPerHour)} pz/h (${SOURCE_LABEL[r.source]})`,
        )
        .join(" · "),
      m.note ?? "",
    ]);

  const info = wb.addWorksheet("Supuestos");
  info.columns = [{ width: 110 }];
  for (const line of [
    `Planeador exportado el ${fmtDay(input.today)}.`,
    "Calendario: 24 h de lunes a sábado al 100 % del rate estándar; el domingo no produce.",
    "Pz/h = tiros por hora × cavidades del molde. Un rate medido en una máquina gana sobre el del molde.",
    "Fuentes del rate: Excel «Db personal.xlsm» (Sheet1), Symphony (molde montado), Manual (corregido en el planeador).",
    "Cada máquina corre sus órdenes una tras otra; ninguna empieza antes de su día de inicio.",
    "Una orden sin rate no tiene fechas y deja sin fechas a las que van después en su máquina.",
  ])
    info.addRow([line]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
