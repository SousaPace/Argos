import "server-only";
import ExcelJS from "exceljs";
import { WEEKDAYS, addDays, weekday, weekdayPlural } from "./analytics";
import { PLANT_TIME_ZONE } from "./db";
import {
  machineHourRows,
  machineStateRows,
  plantDayRows,
  reportShiftRows,
  type Range,
} from "./queries";
import { BASELINE_DAYS, RECENT_DAYS, type Statistics } from "./statistics";
import { modeName, statusStyle, type MachineFeed } from "../symphony/status";
import { pastHourShots, sinceMidnight } from "../symphony/production";

/**
 * The production workbook: a written business report, the forecast with LIVE FORMULAS over the
 * data in the file (so every number can be audited in Excel), and all the real data behind it.
 * exceljs cannot draw native charts: magnitudes are shown with in-cell data bars instead.
 */

const BLUE = "FF288EEB";
const INK = "FF0F1419";
const MUTED = "FF6B7580";
const SHIFT_HOURS: Record<number, string> = {
  1: "6:00–14:30",
  2: "14:30–22:30",
  3: "22:30–6:00",
};
/** Shifts configured in Symphony's main screen (GetShifts in its page). */
const SYMPHONY_SHIFTS = [
  { label: "23:00–7:00", hours: 8 },
  { label: "7:00–15:00", hours: 8 },
  { label: "15:00–23:00", hours: 8 },
];
/** Monday-first column order for the weekday matrix (Excel readers expect the week that way). */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const n0 = "#,##0";
const n1 = "#,##0.0";
const pct = "0.0%";
const fmt = (n: number, d = 0) =>
  new Intl.NumberFormat("es-MX", { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
const pctText = (x: number) => `${x >= 0 ? "+" : ""}${fmt(x * 100, 1)} %`;
const hours = (s: number) => s / 3600;
const longDate = (day: string) =>
  new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

type Col<T> = { header: string; width?: number; value: (r: T) => unknown; numFmt?: string };

/** Writes a table (bold header, optional data bar on some columns); returns the next free row. */
function table<T>(
  ws: ExcelJS.Worksheet,
  startRow: number,
  cols: Col<T>[],
  rows: T[],
  opts: { bars?: string[]; title?: string; freeze?: boolean } = {},
): number {
  let r = startRow;
  if (opts.title) {
    ws.getCell(r, 1).value = opts.title;
    ws.getCell(r, 1).font = { bold: true, size: 12 };
    r++;
  }
  const header = ws.getRow(r);
  cols.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true };
    cell.border = { bottom: { style: "medium" } };
    cell.alignment = { wrapText: true, vertical: "bottom" };
    const col = ws.getColumn(i + 1);
    col.width = Math.max(col.width ?? 0, c.width ?? Math.max(10, c.header.length + 2));
  });
  if (opts.freeze) ws.views = [{ state: "frozen", ySplit: r }];
  const first = r + 1;
  for (const row of rows) {
    r++;
    cols.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.value = c.value(row) as ExcelJS.CellValue;
      if (c.numFmt) cell.numFmt = c.numFmt;
    });
  }
  for (const h of opts.bars ?? []) {
    const i = cols.findIndex((c) => c.header === h);
    if (i < 0 || !rows.length) continue;
    const letter = ws.getColumn(i + 1).letter;
    dataBar(ws, `${letter}${first}:${letter}${r}`);
  }
  return r + 2;
}

function dataBar(ws: ExcelJS.Worksheet, ref: string, color = BLUE) {
  ws.addConditionalFormatting({
    ref,
    rules: [
      {
        type: "dataBar",
        priority: 1,
        gradient: false,
        cfvo: [{ type: "num", value: 0 }, { type: "max" }],
        color: { argb: color },
      } as unknown as ExcelJS.ConditionalFormattingRule,
    ],
  });
}

/** A paragraph across columns A–H (merged, wrapped). */
function para(ws: ExcelJS.Worksheet, r: number, text: string, opts: Partial<ExcelJS.Font> = {}) {
  ws.mergeCells(r, 1, r, 8);
  const cell = ws.getCell(r, 1);
  cell.value = text;
  cell.font = { size: 11, ...opts };
  cell.alignment = { wrapText: true, vertical: "top" };
  // ~110 characters per line across A–H at these widths
  ws.getRow(r).height = Math.max(16, Math.ceil(text.length / 110) * 15 + 2);
  return r + 1;
}

const heading = (ws: ExcelJS.Worksheet, r: number, text: string) => {
  ws.getCell(r, 1).value = text;
  ws.getCell(r, 1).font = { bold: true, size: 13, color: { argb: INK } };
  ws.getCell(r, 1).border = { bottom: { style: "thin" } };
  return r + 1;
};

// ───────────── Pronóstico (formulas) ─────────────

type ForecastRefs = {
  todayProjected?: string;
  /** Same cell without the sheet name, for formulas inside the forecast sheet. */
  todayLocal?: string;
  soFarLocal?: string;
  hoursLeftLocal?: string;
  targetToday?: string;
  targetVsProjection?: string;
  weekTarget?: string;
  weekExpected?: string;
  monthExpected?: string;
  monthLow?: string;
  monthHigh?: string;
  next7Total?: string;
};

function forecastSheet(wb: ExcelJS.Workbook, s: Statistics, baselineDays: Map<string, number>) {
  const ws = wb.addWorksheet("Pronóstico");
  const refs: ForecastRefs = {};
  ws.getColumn(1).width = 30;
  for (let c = 2; c <= 9; c++) ws.getColumn(c).width = 14;
  ws.getCell("A1").value = "Pronóstico — cálculo con fórmulas";
  ws.getCell("A1").font = { bold: true, size: 14 };
  let r = 2;
  r = para(
    ws,
    r,
    "Todas las cifras de esta hoja son fórmulas sobre los datos de la misma hoja: se pueden revisar y recalcular en Excel. Unidad: disparos (no piezas). Día de producción = 6:00 a 6:00 (como el Stoppage Report de Symphony).",
    { color: { argb: MUTED } },
  );
  r++;

  // A. Baseline matrix: 8 weeks × weekday.
  const to = s.range.to;
  const start = addDays(to, -(BASELINE_DAYS - 1));
  r = heading(ws, r, `A. Base: últimas 8 semanas cerradas (${start} a ${to}), disparos por día`);
  const headerRow = r;
  ws.getCell(r, 1).value = "Semana que inicia";
  WEEK_ORDER.forEach((w, i) => {
    ws.getCell(r, i + 2).value = WEEKDAYS[w];
  });
  ws.getRow(r).font = { bold: true };
  r++;
  const firstData = r;
  // Each row = 7 consecutive days starting at the baseline start; each day goes to its weekday column.
  for (let week = 0; week < BASELINE_DAYS / 7; week++) {
    const weekStart = addDays(start, week * 7);
    ws.getCell(r, 1).value = weekStart;
    for (let k = 0; k < 7; k++) {
      const day = addDays(weekStart, k);
      const col = WEEK_ORDER.indexOf(weekday(day)) + 2;
      const v = baselineDays.get(day);
      const cell = ws.getCell(r, col);
      if (v !== undefined) cell.value = v; // missing day stays blank: AVERAGE ignores it
      cell.numFmt = n0;
    }
    r++;
  }
  const lastData = r - 1;
  const meanRow = r;
  const sdRow = r + 1;
  const countRow = r + 2;
  ws.getCell(meanRow, 1).value = "Promedio";
  ws.getCell(sdRow, 1).value = "Desviación estándar";
  ws.getCell(countRow, 1).value = "Días con dato";
  WEEK_ORDER.forEach((w, i) => {
    const L = ws.getColumn(i + 2).letter;
    const range = `${L}${firstData}:${L}${lastData}`;
    const b = s.baseline[w];
    ws.getCell(meanRow, i + 2).value = { formula: `IFERROR(AVERAGE(${range}),0)`, result: b.mean };
    ws.getCell(sdRow, i + 2).value = { formula: `IFERROR(STDEV(${range}),0)`, result: b.sd };
    ws.getCell(countRow, i + 2).value = { formula: `COUNT(${range})`, result: b.days };
    ws.getCell(meanRow, i + 2).numFmt = n0;
    ws.getCell(sdRow, i + 2).numFmt = n0;
  });
  ws.getRow(meanRow).font = { bold: true };
  dataBar(ws, `B${meanRow}:H${meanRow}`);
  const meanRef = (w: number) => `$${ws.getColumn(WEEK_ORDER.indexOf(w) + 2).letter}$${meanRow}`;
  const sdRef = (w: number) => `$${ws.getColumn(WEEK_ORDER.indexOf(w) + 2).letter}$${sdRow}`;
  r = countRow + 1;
  r = para(
    ws,
    r,
    "Método: el pronóstico de un día futuro es el PROMEDIO de los mismos días de la semana de estas 8 semanas; el rango bajo–alto es ± 1 desviación estándar (≈ 2 de cada 3 días caen dentro si el patrón se mantiene). Un día sin dato (no cargado) queda en blanco y no cuenta; un día sin producción cuenta como 0.",
    { italic: true, color: { argb: MUTED } },
  );
  void headerRow;
  r++;

  // B. Today.
  if (s.today) {
    const t = s.today;
    r = heading(ws, r, `B. Hoy: día de producción ${t.day} (${WEEKDAYS[weekday(t.day)]})`);
    const rows: [string, ExcelJS.CellValue, string?][] = [
      ["Disparos hasta ahora", t.shots, n0],
      ["Horas transcurridas del día", t.hoursElapsed, n1],
      ["Horas restantes", { formula: `MAX(0,24-B${r + 1})`, result: 24 - t.hoursElapsed }, n1],
    ];
    const soFar = r;
    refs.soFarLocal = `$B$${soFar}`;
    refs.hoursLeftLocal = `$B$${soFar + 2}`;
    rows.forEach(([label, v, f], i) => {
      ws.getCell(r + i, 1).value = label;
      ws.getCell(r + i, 2).value = v;
      if (f) ws.getCell(r + i, 2).numFmt = f;
    });
    r += rows.length;
    ws.getCell(r, 1).value = "Últimas horas completas (ritmo)";
    const hoursCells = t.recentHours.length ? t.recentHours : [0];
    hoursCells.forEach((h, i) => {
      ws.getCell(r, 2 + i).value = h;
      ws.getCell(r, 2 + i).numFmt = n0;
    });
    const paceRange = `B${r}:${ws.getColumn(1 + hoursCells.length).letter}${r}`;
    r++;
    const paceRow = r - 1;

    // Usual rest of the day by shift: the same weekday in the baseline, shots per shift.
    r++;
    const wName = weekdayPlural(weekday(t.day));
    ws.getCell(r, 1).value = `Los ${wName} de la base, disparos por turno:`;
    ws.getCell(r, 1).font = { bold: true };
    r++;
    ["Día", "Turno 1 (6:00–14:30)", "Turno 2 (14:30–22:30)", "Turno 3 (22:30–6:00)"].forEach(
      (h, i) => {
        ws.getCell(r, i + 1).value = h;
        ws.getCell(r, i + 1).font = { bold: true };
      },
    );
    r++;
    const firstW = r;
    for (const d of t.weekdayShiftDays) {
      ws.getCell(r, 1).value = d.day;
      d.shifts.forEach((v, i) => {
        ws.getCell(r, i + 2).value = v;
        ws.getCell(r, i + 2).numFmt = n0;
      });
      r++;
    }
    const lastW = r - 1;
    const meanW = r;
    ws.getCell(r, 1).value = "Promedio por turno";
    [0, 1, 2].forEach((i) => {
      const L = ws.getColumn(i + 2).letter;
      ws.getCell(r, i + 2).value = t.weekdayShiftDays.length
        ? { formula: `AVERAGE(${L}${firstW}:${L}${lastW})`, result: t.shiftMeans[i] }
        : 0;
      ws.getCell(r, i + 2).numFmt = n0;
    });
    ws.getRow(r).font = { bold: true };
    r++;
    const fracRow = r;
    ws.getCell(r, 1).value = "Parte del turno que falta";
    t.fractionsLeft.forEach((f, i) => {
      ws.getCell(r, i + 2).value = f;
      ws.getCell(r, i + 2).numFmt = pct;
    });
    r += 2;

    ws.getCell(r, 1).value = "CIERRE PROYECTADO DE HOY (patrón por turno)";
    ws.getCell(r, 2).value = {
      formula: `B${soFar}+SUMPRODUCT(B${meanW}:D${meanW},B${fracRow}:D${fracRow})`,
      result: t.projected,
    };
    ws.getCell(r, 2).numFmt = n0;
    ws.getRow(r).font = { bold: true };
    refs.todayProjected = `Pronóstico!$B$${r}`;
    const projRow = r;
    r++;
    ws.getCell(r, 1).value = "Escenario: si sigue el ritmo de las últimas horas";
    ws.getCell(r, 2).value = {
      formula: `B${soFar}+IFERROR(AVERAGE(${paceRange}),0)*B${soFar + 2}`,
      result: t.projectedPace,
    };
    ws.getCell(r, 2).numFmt = n0;
    void paceRow;
    r++;
    ws.getCell(r, 1).value = `Promedio de los ${wName} (base, día completo)`;
    ws.getCell(r, 2).value = { formula: meanRef(weekday(t.day)), result: t.sameWeekday.mean };
    ws.getCell(r, 2).numFmt = n0;
    r++;
    ws.getCell(r, 1).value = "Proyección vs promedio";
    ws.getCell(r, 2).value = {
      formula: `IFERROR(B${projRow}/B${r - 1}-1,0)`,
      result: t.sameWeekday.mean ? t.projected / t.sameWeekday.mean - 1 : 0,
    };
    ws.getCell(r, 2).numFmt = pct;
    r++;
    r = para(
      ws,
      r,
      `Método principal: disparos hasta ahora + para cada turno, su promedio de los ${wName} de la base × la parte del turno que falta (el turno de noche suele producir menos que el de la mañana, por eso no se extrapola el ritmo de una sola hora). El escenario de ritmo supone que las últimas horas completas se repiten hasta las 6:00. Horas con lectura guardada hoy: ${t.hoursWithData}.`,
      { italic: true, color: { argb: MUTED } },
    );
    r++;
    refs.todayLocal = `$B$${projRow}`;
  }

  // C. Next 7 days.
  r = heading(ws, r, "C. Próximos 7 días de producción");
  const forecastTable = (days: string[]) => {
    ["Día", "Día de la semana", "Esperado", "Bajo", "Alto", "Medio rango"].forEach((h, i) => {
      ws.getCell(r, i + 1).value = h;
      ws.getCell(r, i + 1).font = { bold: true };
    });
    r++;
    const first = r;
    for (const day of days) {
      const w = weekday(day);
      const b = s.baseline[w];
      ws.getCell(r, 1).value = day;
      ws.getCell(r, 2).value = WEEKDAYS[w];
      ws.getCell(r, 3).value = { formula: meanRef(w), result: b.mean };
      ws.getCell(r, 4).value = {
        formula: `MAX(0,${meanRef(w)}-${sdRef(w)})`,
        result: Math.max(0, b.mean - b.sd),
      };
      ws.getCell(r, 5).value = { formula: `${meanRef(w)}+${sdRef(w)}`, result: b.mean + b.sd };
      ws.getCell(r, 6).value = {
        formula: `(E${r}-D${r})/2`,
        result: (b.mean + b.sd - Math.max(0, b.mean - b.sd)) / 2,
      };
      for (let c = 3; c <= 6; c++) ws.getCell(r, c).numFmt = n0;
      r++;
    }
    const last = r - 1;
    if (days.length) dataBar(ws, `C${first}:C${last}`);
    return { first, last };
  };
  const n7 = forecastTable(s.next7.map((f) => f.day));
  ws.getCell(r, 2).value = "Total 7 días";
  ws.getCell(r, 3).value = {
    formula: `SUM(C${n7.first}:C${n7.last})`,
    result: s.next7.reduce((a, f) => a + f.expected, 0),
  };
  ws.getCell(r, 3).numFmt = n0;
  ws.getRow(r).font = { bold: true };
  refs.next7Total = `Pronóstico!$C$${r}`;
  r += 2;

  // D. Month.
  if (s.month && s.today) {
    const m = s.month;
    r = heading(ws, r, `D. Cierre del mes (${m.label})`);
    const base = r;
    const lines: [string, ExcelJS.CellValue][] = [
      ["Días cerrados del mes (Stoppage Report)", m.closed],
      ["Días aún sin cerrar en el reporte (lecturas por hora)", m.pending],
      ["Hoy, proyectado (sección B)", { formula: refs.todayLocal!, result: m.todayProjected }],
    ];
    lines.forEach(([label, v], i) => {
      ws.getCell(base + i, 1).value = label;
      ws.getCell(base + i, 2).value = v;
      ws.getCell(base + i, 2).numFmt = n0;
    });
    r = base + lines.length + 1;
    ws.getCell(r, 1).value = "Resto del mes, día por día:";
    ws.getCell(r, 1).font = { bold: true };
    r++;
    const restDays: string[] = [];
    for (
      let d = addDays(s.today.day, 1);
      d.slice(0, 7) === s.today.day.slice(0, 7);
      d = addDays(d, 1)
    )
      restDays.push(d);
    const rest = forecastTable(restDays);
    const sumRow = r;
    ws.getCell(r, 1).value = "Resto del mes: esperado";
    ws.getCell(r, 2).value = restDays.length
      ? { formula: `SUM(C${rest.first}:C${rest.last})`, result: m.rest.expected }
      : 0;
    ws.getCell(r + 1, 1).value = "Resto del mes: margen (raíz de la suma de cuadrados)";
    ws.getCell(r + 1, 2).value = restDays.length
      ? {
          formula: `SQRT(SUMSQ(F${rest.first}:F${rest.last}))`,
          result: (m.rest.high - m.rest.low) / 2,
        }
      : 0;
    const known = `SUM(B${base}:B${base + 2})`;
    ws.getCell(r + 2, 1).value = "CIERRE DEL MES — esperado";
    ws.getCell(r + 2, 2).value = { formula: `${known}+B${sumRow}`, result: m.expected };
    ws.getCell(r + 3, 1).value = "CIERRE DEL MES — bajo";
    ws.getCell(r + 3, 2).value = {
      formula: `${known}+MAX(0,B${sumRow}-B${sumRow + 1})`,
      result: m.low,
    };
    ws.getCell(r + 4, 1).value = "CIERRE DEL MES — alto";
    ws.getCell(r + 4, 2).value = { formula: `${known}+B${sumRow}+B${sumRow + 1}`, result: m.high };
    for (let i = 0; i < 5; i++) ws.getCell(r + i, 2).numFmt = n0;
    ws.getRow(r + 2).font = { bold: true };
    refs.monthExpected = `Pronóstico!$B$${r + 2}`;
    refs.monthLow = `Pronóstico!$B$${r + 3}`;
    refs.monthHigh = `Pronóstico!$B$${r + 4}`;
    r += 5;
    ws.getCell(r, 1).value = "Mismo mes del año pasado (cerrado)";
    ws.getCell(r, 2).value = m.lastYearSameMonth ?? "sin datos";
    ws.getCell(r, 2).numFmt = n0;
    r++;
    if (m.lastYearSameMonth) {
      ws.getCell(r, 1).value = "Esperado vs año pasado";
      ws.getCell(r, 2).value = {
        formula: `B${sumRow + 2}/B${r - 1}-1`,
        result: m.expected / m.lastYearSameMonth - 1,
      };
      ws.getCell(r, 2).numFmt = pct;
      r++;
    }
    r = para(
      ws,
      r + 1,
      "Método: lo ya producido en el mes + hoy proyectado + para cada día restante el promedio de su día de la semana (sección A). El margen del resto del mes suma los márgenes diarios en cuadratura (supone días independientes), por eso crece más lento que sumarlos directo.",
      { italic: true, color: { argb: MUTED } },
    );
  }
  // E. Targets (plant rules, 2026-10-23).
  if (s.today) {
    const t = s.today;
    r += 1;
    r = heading(ws, r, "E. Meta de hoy (regla de la planta)");
    r = para(
      ws,
      r,
      "Meta del día = suma del estándar por hora de las máquinas que están corriendo (al menos un disparo desde las 6:00) × 24 h. Meta de un turno = esa misma suma × las horas que dura el turno (turnos configurados en Symphony: 23:00–7:00, 7:00–15:00, 15:00–23:00). Las máquinas corriendo sin estándar en Symphony quedan fuera de la meta.",
      { color: { argb: MUTED } },
    );
    if (!t.target || t.target.target <= 0) {
      r = para(ws, r, "Hoy no hay máquinas con estándar corriendo: no hay meta.", { italic: true });
    } else {
      ["Máquina", "Estándar / h", "Disparos hoy", "Meta del día (× 24 h)"].forEach((h, i) => {
        ws.getCell(r, i + 1).value = h;
        ws.getCell(r, i + 1).font = { bold: true };
      });
      r++;
      const first = r;
      for (const m of t.target.machines) {
        ws.getCell(r, 1).value = m.name;
        ws.getCell(r, 2).value = m.standardPerHour > 0 ? m.standardPerHour : "sin estándar";
        ws.getCell(r, 3).value = m.shots;
        ws.getCell(r, 4).value = {
          formula: `IF(ISNUMBER(B${r}),B${r}*24,0)`,
          result: m.standardPerHour > 0 ? m.standardPerHour * 24 : 0,
        };
        for (const c of [2, 3, 4]) ws.getCell(r, c).numFmt = n1;
        r++;
      }
      const last = r - 1;
      dataBar(ws, `D${first}:D${last}`);
      const sumStd = r;
      ws.getCell(r, 1).value = "Suma del estándar por hora";
      ws.getCell(r, 2).value = { formula: `SUM(B${first}:B${last})`, result: t.target.target / 24 };
      ws.getCell(r, 2).numFmt = n1;
      r++;
      const targetRow = r;
      ws.getCell(r, 1).value = "META DEL DÍA";
      ws.getCell(r, 2).value = { formula: `B${sumStd}*24`, result: t.target.target };
      ws.getCell(r, 2).numFmt = n0;
      ws.getRow(r).font = { bold: true };
      refs.targetToday = `Pronóstico!$B$${r}`;
      r++;
      ws.getCell(r, 1).value = "Proyección de cierre (sección B) / meta";
      ws.getCell(r, 2).value = {
        formula: `${refs.todayLocal}/B${targetRow}`,
        result: t.projected / t.target.target,
      };
      ws.getCell(r, 2).numFmt = pct;
      refs.targetVsProjection = `Pronóstico!$B$${r}`;
      r++;
      ws.getCell(r, 1).value = "Disparos que faltan para la meta";
      ws.getCell(r, 2).value = {
        formula: `MAX(0,B${targetRow}-${refs.soFarLocal})`,
        result: Math.max(0, t.target.target - t.shots),
      };
      ws.getCell(r, 2).numFmt = n0;
      r++;
      ws.getCell(r, 1).value = "Ritmo necesario (disparos por hora)";
      ws.getCell(r, 2).value = {
        formula: `IFERROR(B${r - 1}/${refs.hoursLeftLocal},0)`,
        result: Math.max(0, t.target.target - t.shots) / Math.max(1e-9, 24 - t.hoursElapsed),
      };
      ws.getCell(r, 2).numFmt = n0;
      r += 2;
      ws.getCell(r, 1).value = "Meta por turno (Symphony)";
      ws.getCell(r, 1).font = { bold: true };
      r++;
      for (const sh of SYMPHONY_SHIFTS) {
        ws.getCell(r, 1).value = `Turno ${sh.label}`;
        ws.getCell(r, 2).value = {
          formula: `B${sumStd}*${sh.hours}`,
          result: (t.target.target / 24) * sh.hours,
        };
        ws.getCell(r, 2).numFmt = n0;
        ws.getCell(r, 3).value = `${sh.hours} h`;
        r++;
      }
      r = para(
        ws,
        r + 1,
        `${t.target.running} máquinas corriendo hoy${t.target.withoutStandard ? `, ${t.target.withoutStandard} sin estándar (fuera de la meta)` : ""}. Las metas se guardan día por día desde el 23 de octubre de 2026: antes de esa fecha Symphony no conserva el estándar de cada día, por eso los días anteriores no tienen meta.`,
        { italic: true, color: { argb: MUTED } },
      );
    }
  }

  // F. Weekly plan: Monday–Saturday.
  if (s.week) {
    const w = s.week;
    r += 1;
    r = heading(ws, r, `F. Plan semanal: ${w.monday} (lunes) a ${w.saturday} (sábado)`);
    r = para(
      ws,
      r,
      "El plan semanal cuenta 6 días, de lunes a sábado: el domingo no cuenta (regla de la planta). Meta semanal = meta del día × 6. El avance y la proyección también dejan fuera el domingo.",
      { color: { argb: MUTED } },
    );
    const base = r;
    const lines: [string, ExcelJS.CellValue][] = [
      ["Días cerrados de la semana (lun–sáb)", w.closed],
      ["Días aún sin cerrar en el reporte", w.pending],
      [
        "Hoy, proyectado (sección B)",
        { formula: refs.todayLocal ?? "0", result: w.todayProjected },
      ],
    ];
    lines.forEach(([label, v], i) => {
      ws.getCell(base + i, 1).value = label;
      ws.getCell(base + i, 2).value = v;
      ws.getCell(base + i, 2).numFmt = n0;
    });
    r = base + lines.length;
    if (!w.todayProjected) ws.getCell(base + 2, 2).value = 0; // today is Sunday: not counted
    const restExpected = r;
    ws.getCell(r, 1).value = `Resto de la semana (${w.restDays.length} días, promedio de su día)`;
    ws.getCell(r, 2).value = w.rest.expected;
    ws.getCell(r, 2).numFmt = n0;
    r++;
    const weekExp = r;
    ws.getCell(r, 1).value = "PROYECCIÓN DE LA SEMANA";
    ws.getCell(r, 2).value = { formula: `SUM(B${base}:B${restExpected})`, result: w.expected };
    ws.getCell(r, 2).numFmt = n0;
    ws.getRow(r).font = { bold: true };
    refs.weekExpected = `Pronóstico!$B$${r}`;
    r++;
    ws.getCell(r, 1).value = "Rango (bajo – alto)";
    ws.getCell(r, 2).value = w.low;
    ws.getCell(r, 3).value = w.high;
    ws.getCell(r, 2).numFmt = n0;
    ws.getCell(r, 3).numFmt = n0;
    r++;
    if (w.target !== null && refs.targetToday) {
      const tRow = r;
      ws.getCell(r, 1).value = "META SEMANAL (meta del día × 6)";
      ws.getCell(r, 2).value = {
        formula: `${refs.targetToday.replace("Pronóstico!", "")}*6`,
        result: w.target,
      };
      ws.getCell(r, 2).numFmt = n0;
      ws.getRow(r).font = { bold: true };
      refs.weekTarget = `Pronóstico!$B$${r}`;
      r++;
      ws.getCell(r, 1).value = "Proyección / meta semanal";
      ws.getCell(r, 2).value = { formula: `B${weekExp}/B${tRow}`, result: w.expected / w.target };
      ws.getCell(r, 2).numFmt = pct;
      r++;
    } else {
      r = para(ws, r, "Sin meta del día hoy: no hay meta semanal.", { italic: true });
    }
  }
  return refs;
}

// ───────────── Reporte (business report, in words) ─────────────

function fillReport(ws: ExcelJS.Worksheet, s: Statistics, generated: string, refs: ForecastRefs) {
  for (let c = 1; c <= 8; c++) ws.getColumn(c).width = 15;
  ws.getColumn(1).width = 34;
  let r = 1;
  ws.getCell(r, 1).value = "Reporte de producción — fundición a presión (máquinas DCM)";
  ws.getCell(r, 1).font = { bold: true, size: 16 };
  r++;
  r = para(
    ws,
    r,
    `Periodo analizado: ${longDate(s.range.from)} a ${longDate(s.range.to)} (días de producción de 6:00 a 6:00). Generado: ${generated}; fuente: pantalla de máquinas Symphony (Stoppage Report diario y lecturas en vivo guardadas por IRL Tracking). Unidad: DISPAROS de máquina, no piezas.`,
    { color: { argb: MUTED } },
  );
  r++;

  const t = s.totals;
  const days = s.coverage.daysWithData;
  const shifts = s.shifts.map((x) => ({ ...x, perDay: x.days ? x.shots / x.days : 0 }));
  const shiftAvg = shifts.length ? shifts.reduce((a, x) => a + x.perDay, 0) / shifts.length : 0;
  const bestShift = [...shifts].sort((a, b) => b.perDay - a.perDay)[0];
  const worstShift = [...shifts].sort((a, b) => a.perDay - b.perDay)[0];
  const mostStopShift = [...shifts].sort((a, b) => b.stopS - a.stopS)[0];
  const wd = s.weekdays.filter((w) => w.days > 0);
  const bestWd = [...wd].sort((a, b) => b.mean - a.mean)[0];
  const worstWd = [...wd].sort((a, b) => a.mean - b.mean)[0];
  const top = s.machines.slice(0, 5);
  const topShare = t.shots ? top.reduce((a, m) => a + m.shots, 0) / t.shots : 0;
  const byStops = [...s.machines].sort((a, b) => b.stopS - a.stopS).slice(0, 3);
  const drops = s.machineDrops.filter((m) => m.change < 0).slice(0, 3);
  const rises = [...s.machineDrops]
    .reverse()
    .filter((m) => m.change > 0)
    .slice(0, 3);

  // 1. Executive summary
  r = heading(ws, r, "1. Resumen ejecutivo");
  const bullets: string[] = [
    `• Se hicieron ${fmt(t.shots)} disparos en ${fmt(days)} días de producción con datos: ${fmt(t.avgPerDay)} por día en promedio.${t.best ? ` El mejor día fue el ${longDate(t.best.day)} con ${fmt(t.best.shots)}.` : ""}`,
    `• Tendencia del periodo: ${s.trendPer30 >= 0 ? "+" : ""}${fmt(s.trendPer30)} disparos/día cada 30 días (pendiente de una recta ajustada a los datos diarios).${s.change28 !== null ? ` Los últimos 28 días van ${pctText(s.change28)} contra los 28 anteriores.` : ""}`,
  ];
  if (s.today)
    bullets.push(
      `• Hoy (${longDate(s.today.day)}) lleva ${fmt(s.today.shots)} disparos y, con el patrón usual de sus turnos, cerraría en ~${fmt(s.today.projected)}: ${s.today.sameWeekday.mean ? pctText(s.today.projected / s.today.sameWeekday.mean - 1) : "sin referencia"} contra un ${WEEKDAYS[weekday(s.today.day)].toLowerCase()} promedio (${fmt(s.today.sameWeekday.mean)}). Si se mantuviera el ritmo de las últimas horas, cerraría en ~${fmt(s.today.projectedPace)}.`,
    );
  if (s.month)
    bullets.push(
      `• ${s.month.label[0].toUpperCase()}${s.month.label.slice(1)} cerraría en ~${fmt(s.month.expected)} disparos (rango ${fmt(s.month.low)} – ${fmt(s.month.high)})${s.month.lastYearSameMonth ? `, ${pctText(s.month.expected / s.month.lastYearSameMonth - 1)} vs el mismo mes del año pasado (${fmt(s.month.lastYearSameMonth)})` : ""}.`,
    );
  const tt = s.today?.target;
  if (s.today && tt && tt.target > 0) {
    const ratio = s.today.projected / tt.target;
    const missing = Math.max(0, tt.target - s.today.shots);
    const hoursLeft = Math.max(1e-9, 24 - s.today.hoursElapsed);
    bullets.push(
      `• META DE HOY: ${fmt(tt.target)} disparos (suma del estándar por hora de las ${tt.running} máquinas corriendo × 24 h). Con la proyección de ${fmt(s.today.projected)} se llegaría al ${fmt(ratio * 100, 0)} % de la meta: ${ratio >= 1 ? "SÍ se llega" : `NO se llega; faltan ${fmt(missing)} disparos, ${fmt(missing / hoursLeft)} por hora en las ${fmt(hoursLeft, 1)} h que quedan`}.`,
    );
  } else {
    bullets.push("• Hoy no hay máquinas con estándar corriendo: no hay meta del día.");
  }
  if (s.week) {
    bullets.push(
      `• Semana (lunes ${s.week.monday} a sábado ${s.week.saturday}, sin domingo): proyección ~${fmt(s.week.expected)} disparos${s.week.target ? ` contra una meta semanal de ${fmt(s.week.target)} (meta del día × 6): ${fmt((s.week.expected / s.week.target) * 100, 0)} %` : ""}.`,
    );
  }
  for (const b of bullets) r = para(ws, r, b);
  r++;

  // Key figures with formulas pointing at the forecast sheet.
  const kf: [string, ExcelJS.CellValue, string][] = [
    ["Disparos en el periodo", t.shots, n0],
    ["Promedio por día de producción", t.avgPerDay, n0],
    ["Horas de paro registradas (suma de máquinas)", hours(t.stopS), n1],
    ["Paros registrados", t.stops, n0],
  ];
  if (refs.todayProjected)
    kf.push([
      "Hoy — cierre proyectado",
      { formula: refs.todayProjected, result: s.today?.projected },
      n0,
    ]);
  if (refs.next7Total)
    kf.push([
      "Próximos 7 días — esperado",
      { formula: refs.next7Total, result: s.next7.reduce((a, f) => a + f.expected, 0) },
      n0,
    ]);
  if (refs.monthExpected && s.month) {
    kf.push([
      "Mes — cierre esperado",
      { formula: refs.monthExpected, result: s.month.expected },
      n0,
    ]);
    kf.push(["Mes — bajo", { formula: refs.monthLow!, result: s.month.low }, n0]);
    kf.push(["Mes — alto", { formula: refs.monthHigh!, result: s.month.high }, n0]);
  }
  if (refs.targetToday && tt) {
    kf.push(["Meta de hoy", { formula: refs.targetToday, result: tt.target }, n0]);
    kf.push([
      "Proyección de hoy / meta",
      { formula: refs.targetVsProjection!, result: s.today!.projected / tt.target },
      pct,
    ]);
  }
  if (refs.weekExpected && s.week) {
    kf.push([
      "Semana (lun–sáb) — proyección",
      { formula: refs.weekExpected, result: s.week.expected },
      n0,
    ]);
    if (refs.weekTarget && s.week.target)
      kf.push([
        "Semana — meta (meta del día × 6)",
        { formula: refs.weekTarget, result: s.week.target },
        n0,
      ]);
  }
  r = table(
    ws,
    r,
    [
      { header: "Cifra clave", width: 34, value: (x: (typeof kf)[number]) => x[0] },
      { header: "Valor", width: 15, value: (x) => x[1] },
    ],
    kf,
  );
  kf.forEach((x, i) => {
    ws.getCell(r - 2 - kf.length + 1 + i, 2).numFmt = x[2];
  });

  // 2. Shifts
  r = heading(ws, r, "2. Turnos (definición del Stoppage Report de Symphony)");
  if (bestShift && worstShift) {
    r = para(
      ws,
      r,
      `El turno ${bestShift.shift} (${SHIFT_HOURS[bestShift.shift]}) es el que más produce: ${fmt(bestShift.perDay)} disparos por día, ${pctText(shiftAvg ? bestShift.perDay / shiftAvg - 1 : 0)} sobre el promedio de los tres turnos. El que menos produce es el ${worstShift.shift} (${SHIFT_HOURS[worstShift.shift]}) con ${fmt(worstShift.perDay)}. El turno con más tiempo de paro es el ${mostStopShift.shift}: ${fmt(hours(mostStopShift.stopS) / Math.max(1, mostStopShift.days), 1)} horas-máquina de paro por día. Ojo: los turnos no duran lo mismo (8.5 h, 8 h y 7.5 h) y la pantalla en vivo de Symphony usa otros horarios (23–7, 7–15, 15–23).`,
    );
  }
  r = table(
    ws,
    r + 1,
    [
      {
        header: "Turno",
        value: (x: (typeof shifts)[number]) => `${x.shift} (${SHIFT_HOURS[x.shift]})`,
        width: 20,
      },
      { header: "Disparos por día", value: (x) => Math.round(x.perDay), numFmt: n0 },
      {
        header: "Disparos por hora del turno",
        value: (x) => Math.round(x.perDay / [8.5, 8, 7.5][x.shift - 1]),
        numFmt: n0,
      },
      { header: "Paros por día", value: (x) => (x.days ? x.stops / x.days : 0), numFmt: n1 },
      {
        header: "Horas de paro por día",
        value: (x) => (x.days ? hours(x.stopS) / x.days : 0),
        numFmt: n1,
      },
    ],
    shifts,
    { bars: ["Disparos por día", "Disparos por hora del turno"] },
  );

  // 3. Weekday
  r = heading(ws, r, "3. Día de la semana");
  if (bestWd && worstWd)
    r = para(
      ws,
      r,
      `Los ${weekdayPlural(bestWd.weekday)} son los días de mayor producción (${fmt(bestWd.mean)} disparos en promedio) y los ${weekdayPlural(worstWd.weekday)} los de menor (${fmt(worstWd.mean)}): una diferencia de ${pctText(worstWd.mean ? bestWd.mean / worstWd.mean - 1 : 0)}. La variación dentro de cada día (desviación estándar) indica qué tan confiable es usar ese promedio para planear.`,
    );
  r = table(
    ws,
    r + 1,
    [
      { header: "Día", value: (x: (typeof s.weekdays)[number]) => WEEKDAYS[x.weekday], width: 14 },
      { header: "Promedio de disparos", value: (x) => Math.round(x.mean), numFmt: n0 },
      { header: "Desviación estándar", value: (x) => Math.round(x.sd), numFmt: n0 },
      { header: "Variación (CV)", value: (x) => (x.mean ? x.sd / x.mean : 0), numFmt: pct },
      { header: "Días en la muestra", value: (x) => x.days },
    ],
    WEEK_ORDER.map((w) => s.weekdays[w]),
    { bars: ["Promedio de disparos"] },
  );

  // 4. Machines
  r = heading(ws, r, "4. Máquinas");
  r = para(
    ws,
    r,
    `Las 5 máquinas que más disparan concentran el ${fmt(topShare * 100, 1)} % del total (${top.map((m) => m.name).join(", ")}). Las de más tiempo de paro: ${byStops.map((m) => `${m.name} (${fmt(hours(m.stopS))} h)`).join(", ")}.`,
  );
  if (drops.length)
    r = para(
      ws,
      r,
      `Mayores caídas en disparos por día (promedio de los últimos ${RECENT_DAYS} días vs sus propias 8 semanas anteriores): ${drops.map((m) => `${m.name} ${fmt(m.recentAvg - m.baselineAvg)} por día (${fmt(m.recentAvg)} vs ${fmt(m.baselineAvg)}, ${pctText(m.change)})`).join("; ")}. Una caída a 0 significa que la máquina no disparó en esos días: conviene revisar si es por cambio de molde, mantenimiento o falla.`,
    );
  if (rises.length)
    r = para(
      ws,
      r,
      `Mayores subidas en disparos por día: ${rises.map((m) => `${m.name} +${fmt(m.recentAvg - m.baselineAvg)} por día (${fmt(m.recentAvg)} vs ${fmt(m.baselineAvg)})`).join("; ")}.`,
    );
  r = table(
    ws,
    r + 1,
    [
      { header: "Máquina", value: (x: (typeof s.machines)[number]) => x.name, width: 12 },
      { header: "Disparos", value: (x) => x.shots, numFmt: n0 },
      { header: "% del total", value: (x) => (t.shots ? x.shots / t.shots : 0), numFmt: pct },
      { header: "Días activos", value: (x) => x.activeDays },
      {
        header: "Disparos por día activo",
        value: (x) => (x.activeDays ? x.shots / x.activeDays : 0),
        numFmt: n0,
      },
      { header: "Paros", value: (x) => x.stops, numFmt: n0 },
      { header: "Horas de paro", value: (x) => hours(x.stopS), numFmt: n1 },
    ],
    s.machines,
    { bars: ["Disparos", "Horas de paro"] },
  );

  // 5. Predictions
  r = heading(ws, r, "5. Predicciones y cómo se calcularon");
  r = para(
    ws,
    r,
    "Las predicciones usan solo la historia registrada; los cálculos completos, con fórmulas que se pueden revisar, están en la hoja «Pronóstico».",
  );
  const methods = [
    "• Base: los últimos 56 días de producción cerrados (8 semanas). Se usa una ventana reciente para que refleje la mezcla actual de moldes y máquinas.",
    "• Día futuro: promedio de los mismos días de la semana en la base (los domingos se parecen a los domingos). Rango: ± 1 desviación estándar.",
    "• Hoy: lo producido + para cada turno, su promedio en ese mismo día de la semana × la parte del turno que falta. Escenario alterno: el ritmo de las últimas 3 horas completas sostenido hasta las 6:00 (sobreestima si las horas recientes son del turno fuerte).",
    "• Mes: lo cerrado + lo pendiente de cerrar + hoy proyectado + el pronóstico de cada día restante. El margen suma los márgenes diarios en cuadratura.",
    "• Tendencia: pendiente de una recta de mínimos cuadrados sobre los disparos diarios del periodo, expresada por cada 30 días.",
    "• Qué NO sabe el modelo: días festivos, paros programados, cambios de molde planeados o pedidos. Si se conocen, la predicción debe ajustarse a mano.",
  ];
  for (const m of methods) r = para(ws, r, m);
  r++;
  r = table(
    ws,
    r,
    [
      { header: "Día", value: (x: (typeof s.next7)[number]) => x.day, width: 12 },
      { header: "Día de la semana", value: (x) => WEEKDAYS[weekday(x.day)], width: 14 },
      { header: "Esperado", value: (x) => Math.round(x.expected), numFmt: n0 },
      { header: "Bajo", value: (x) => Math.round(x.low), numFmt: n0 },
      { header: "Alto", value: (x) => Math.round(x.high), numFmt: n0 },
    ],
    s.next7,
    { title: "Próximos 7 días", bars: ["Esperado"] },
  );

  // 6. Limits / data gaps
  r = heading(ws, r, "6. Límites de los datos (DATA GAP)");
  const gaps = [
    "• META: definida por la planta el 23 oct 2026 (estándar por hora de las máquinas corriendo × 24 h; por turno × horas del turno; semana = 6 días). Symphony solo guarda el estándar ACTUAL de cada máquina, así que la meta existe desde ese día en adelante; los días anteriores no tienen meta y no se calcula su cumplimiento.",
    "• PIEZAS: todo está en disparos. Para piezas falta el número de cavidades por molde (Symphony lo muestra en su reporte detallado por máquina; aún no se carga).",
    "• TURNOS: los oficiales son los configurados en Symphony (23–7, 7–15, 15–23). La historia anterior solo existe en el Stoppage Report, que agrupa por 6:00–14:30 / 14:30–22:30 / 22:30–6:00: por eso la sección 2 usa esos; el detalle por turno oficial se irá formando con las lecturas por hora que guarda IRL Tracking.",
    "• SCRAP por día: el reporte histórico no trae scrap; solo existe desde que IRL Tracking empezó a guardar lecturas en vivo (hoja «Días calendario»).",
    `• COBERTURA: ${fmt(s.coverage.daysWithData)} de ${fmt(s.coverage.daysInRange)} días del periodo tienen reporte cargado. Historia disponible en Symphony desde ${s.coverage.first ?? "—"}.`,
    "• «DCM 51» aparece dos veces en Symphony (dos máquinas con el mismo nombre) con los mismos números: se cuenta una sola vez.",
  ];
  for (const g of gaps) r = para(ws, r, g);
  return ws;
}

// ───────────── workbook ─────────────

export async function productionWorkbook(
  s: Statistics,
  live: MachineFeed | null,
  exportRange: Range,
): Promise<Buffer> {
  const baselineDays = new Map(s.baselineDays.map((d) => [d.day, d.shots]));
  const wb = new ExcelJS.Workbook();
  wb.creator = "IRL Tracking";
  wb.created = new Date();
  const generated = new Intl.DateTimeFormat("es-MX", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: PLANT_TIME_ZONE,
  }).format(new Date());

  // The report is the first tab (it opens there) but is filled after the forecast, whose cells
  // it references.
  const reportWs = wb.addWorksheet("Reporte", { views: [{ showGridLines: false }] });
  const refs = forecastSheet(wb, s, baselineDays);
  fillReport(reportWs, s, generated, refs);

  const [shiftRows, hourRows, stateRows, plantDays] = await Promise.all([
    reportShiftRows(exportRange),
    machineHourRows(exportRange),
    machineStateRows(exportRange),
    plantDayRows(exportRange),
  ]);

  let ws = wb.addWorksheet("Días de producción");
  table(
    ws,
    1,
    [
      { header: "Día de producción", value: (d: Statistics["days"][number]) => d.day, width: 16 },
      { header: "Día de la semana", value: (d) => WEEKDAYS[weekday(d.day)], width: 14 },
      { header: "Disparos", value: (d) => d.shots, numFmt: n0 },
      { header: "Promedio 7 días", value: (d) => d.avg7, numFmt: n0 },
      { header: "Meta del día", value: (d) => d.target, numFmt: n0 },
      {
        header: "% de la meta",
        value: (d) => (d.target ? d.shots / d.target : null),
        numFmt: pct,
      },
      { header: "Máquinas con disparos", value: (d) => d.machines },
      { header: "Paros", value: (d) => d.stops, numFmt: n0 },
      { header: "Horas de paro", value: (d) => hours(d.stopS), numFmt: n1 },
    ],
    s.days,
    { bars: ["Disparos"], freeze: true },
  );

  ws = wb.addWorksheet("Turnos (detalle)");
  table(
    ws,
    1,
    [
      { header: "Día de producción", value: (x: (typeof shiftRows)[number]) => x.day, width: 16 },
      { header: "Máquina", value: (x) => x.name },
      { header: "Serial Symphony", value: (x) => x.ser },
      { header: "Turno", value: (x) => x.shift },
      { header: "Horario del turno", value: (x) => SHIFT_HOURS[x.shift], width: 14 },
      { header: "Primer disparo", value: (x) => x.first_shot, width: 19 },
      { header: "Último disparo", value: (x) => x.last_shot, width: 19 },
      { header: "Disparos", value: (x) => x.shots, numFmt: n0 },
      { header: "Paros", value: (x) => x.stops },
      { header: "Paro más largo (min)", value: (x) => x.longest_stop_s / 60, numFmt: n1 },
      { header: "Tiempo de paro (h)", value: (x) => hours(x.stop_time_s), numFmt: n1 },
    ],
    shiftRows,
    { freeze: true },
  );

  ws = wb.addWorksheet("Máquinas ahora");
  if (live) {
    table(
      ws,
      1,
      [
        { header: "Máquina", value: (m: MachineFeed["machines"][number]) => m.name },
        { header: "Serial", value: (m) => m.ser },
        { header: "Estado", value: (m) => statusStyle(m.status).label },
        { header: "Modo", value: (m) => modeName(m.mode) },
        { header: "Molde", value: (m) => m.detail.dieId },
        { header: "Nº de parte", value: (m) => m.part, width: 18 },
        { header: "Parte", value: (m) => m.partName, width: 34 },
        {
          header: "Disparos hoy (00:00)",
          value: (m) => sinceMidnight(m.detail.hourlyShots, live.hour),
          numFmt: n0,
        },
        {
          header: "Scrap hoy",
          value: (m) => sinceMidnight(m.detail.hourlyScrap, live.hour),
          numFmt: n0,
        },
        { header: "Disparos última hora", value: (m) => pastHourShots(m) },
        { header: "Estándar / h", value: (m) => m.detail.standardPerHour || null },
        { header: "Desempeño", value: (m) => m.perf, numFmt: pct },
        { header: "Calidad", value: (m) => m.detail.quality, numFmt: pct },
        { header: "Ciclo (s)", value: (m) => m.cycleTime, numFmt: n1 },
        { header: "Contador de disparos", value: (m) => m.detail.shotCount, numFmt: n0 },
      ],
      live.machines,
      { bars: ["Disparos hoy (00:00)"], freeze: true },
    );
  } else {
    ws.getCell("A1").value = "Sin conexión con la pantalla de máquinas al generar el archivo.";
  }

  ws = wb.addWorksheet("Días calendario (en vivo)");
  table(
    ws,
    1,
    [
      { header: "Día (00:00–24:00)", value: (x: (typeof plantDays)[number]) => x.day, width: 16 },
      { header: "Disparos", value: (x) => x.shots, numFmt: n0 },
      { header: "Scrap", value: (x) => x.scrap, numFmt: n0 },
      { header: "% scrap", value: (x) => (x.shots ? x.scrap / x.shots : 0), numFmt: pct },
      { header: "Arranque", value: (x) => x.startup, numFmt: n0 },
    ],
    plantDays,
    { bars: ["Disparos"], freeze: true },
  );

  ws = wb.addWorksheet("Horas por máquina");
  table(
    ws,
    1,
    [
      { header: "Hora", value: (x: (typeof hourRows)[number]) => x.hour, width: 17 },
      { header: "Máquina", value: (x) => x.name },
      { header: "Serial", value: (x) => x.ser },
      { header: "Disparos", value: (x) => x.shots, numFmt: n0 },
      { header: "Scrap", value: (x) => x.scrap, numFmt: n0 },
      { header: "Arranque", value: (x) => x.startup, numFmt: n0 },
      {
        header: "Fuente",
        value: (x) => (x.source === "disparos" ? "recuperada (disparos; sin scrap)" : "en vivo"),
      },
    ],
    hourRows,
    { freeze: true },
  );

  ws = wb.addWorksheet("Estados de máquina");
  table(
    ws,
    1,
    [
      { header: "Máquina", value: (x: (typeof stateRows)[number]) => x.name },
      { header: "Serial", value: (x) => x.ser },
      { header: "Desde", value: (x) => x.since, width: 19 },
      { header: "Hasta", value: (x) => x.until, width: 19 },
      { header: "Minutos", value: (x) => Number(x.minutes), numFmt: n1 },
      { header: "Estado", value: (x) => statusStyle(x.status).label },
      { header: "Modo", value: (x) => modeName(x.mode) },
      { header: "Molde", value: (x) => x.die_id },
      { header: "Nº de parte", value: (x) => x.part, width: 18 },
      { header: "Parte", value: (x) => x.part_name, width: 34 },
    ],
    stateRows,
    { freeze: true },
  );

  ws = wb.addWorksheet("Léeme");
  ws.getColumn(1).width = 28;
  ws.getColumn(2).width = 100;
  const readme: [string, string][] = [
    ["Generado", generated],
    ["Periodo del reporte", `${s.range.from} a ${s.range.to} (días de producción cerrados)`],
    ["Datos exportados", `${exportRange.from} a ${exportRange.to}`],
    ["Reporte", "Reporte de negocio en palabras: qué pasó, patrones, predicciones, límites."],
    ["Pronóstico", "Cálculo de las predicciones con fórmulas de Excel sobre la base de 8 semanas."],
    [
      "Días de producción",
      "Totales por día de producción (6:00–6:00) del Stoppage Report de Symphony.",
    ],
    [
      "Turnos (detalle)",
      "Una fila por día, máquina y turno del Stoppage Report, tal como lo publica Symphony.",
    ],
    ["Máquinas ahora", "Lectura en vivo al momento de generar el archivo."],
    [
      "Días calendario (en vivo)",
      "Totales de planta por día natural (00:00–24:00) con scrap, desde la pantalla en vivo.",
    ],
    [
      "Horas por máquina",
      "Disparos, scrap y arranque por máquina y hora (en vivo desde que corre el recolector; las horas «recuperadas» se contaron disparo por disparo en Symphony y no traen scrap ni arranque).",
    ],
    [
      "Estados de máquina",
      "Intervalos de estado / modo / molde / parte por máquina (muestra cada minuto).",
    ],
    ["Unidad", "DISPAROS de máquina. No son piezas: falta el número de cavidades por molde."],
    [
      "Turnos",
      "Stoppage Report: 1 = 6:00–14:30, 2 = 14:30–22:30, 3 = 22:30–6:00. Pantalla en vivo: 23–7, 7–15, 15–23.",
    ],
    [
      "Fuente",
      "Symphony (http://10.101.108.71:8080), solo lectura. Nada se escribe en Symphony ni en Atlas.",
    ],
  ];
  table(
    ws,
    1,
    [
      { header: "Hoja / concepto", value: (x: [string, string]) => x[0], width: 28 },
      { header: "Descripción", value: (x) => x[1], width: 100 },
    ],
    readme,
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}
