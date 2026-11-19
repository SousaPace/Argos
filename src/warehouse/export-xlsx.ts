import ExcelJS from "exceljs";
import type { PartRoutes } from "@/atlas/part-route";
import {
  BOXES_PER_POSITION,
  RACK_POSITIONS,
  SIDE_CAPACITY,
  UNKNOWN_PART,
  isArea,
  misplaced,
  missingFields,
  type Rack,
  type WarehouseBox,
} from "./racks";

/**
 * Pieces of a group of boxes = the sum of the pieces typed per box. Boxes captured without pieces
 * add nothing: the cell is then shown in orange with a note saying how many boxes lack them.
 */
class Pieces {
  constructor(
    readonly sum: number,
    readonly missing: number,
  ) {}
}
const pieces = (list: WarehouseBox[]) =>
  new Pieces(
    list.reduce((s, b) => s + (b.pieces ?? 0), 0),
    list.filter((b) => !b.pieces).length,
  );

const HEAD: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: "FFFFFFFF" } },
  fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF12324F" } },
  alignment: { vertical: "middle", wrapText: true },
};
const TOTAL: Partial<ExcelJS.Style> = {
  font: { bold: true },
  fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } },
};
const GAP: Partial<ExcelJS.Style> = {
  font: { italic: true, color: { argb: "FFB45309" } },
};

function sheet(
  wb: ExcelJS.Workbook,
  name: string,
  columns: { header: string; width: number }[],
) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = columns;
  ws.getRow(1).eachCell((c) => (c.style = HEAD));
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length },
  };
  return ws;
}

/** Adds a row; Pieces cells become numbers, marked when some boxes have no pieces typed. */
function addRow(ws: ExcelJS.Worksheet, values: unknown[], style?: Partial<ExcelJS.Style>) {
  const row = ws.addRow(values.map((v) => (v instanceof Pieces ? v.sum : v)));
  if (style) row.eachCell((c) => (c.style = style));
  values.forEach((v, i) => {
    if (!(v instanceof Pieces)) return;
    const c = row.getCell(i + 1);
    c.numFmt = "#,##0";
    if (!v.missing) return;
    c.style = { ...c.style, ...GAP };
    c.note = `${v.missing} caja${v.missing > 1 ? "s" : ""} sin piezas capturadas: no se cuentan.`;
  });
  return row;
}

function totalRow(ws: ExcelJS.Worksheet, values: unknown[]) {
  return addRow(ws, values, TOTAL);
}

const part = (b: WarehouseBox) => b.partNumber ?? UNKNOWN_PART;
const pct = (n: number, of: number) => (of ? n / of : 0);
const count = (boxes: WarehouseBox[], kind?: "FG" | "WIP") =>
  kind ? boxes.filter((b) => b.kind === kind).length : boxes.length;
const incomplete = (boxes: WarehouseBox[]) =>
  boxes.filter((b) => missingFields(b).length).length;
const uniq = (xs: (string | null)[]) =>
  [...new Set(xs.filter((x): x is string => !!x))].sort();

function groupBy<K>(
  boxes: WarehouseBox[],
  key: (b: WarehouseBox) => K,
): Map<K, WarehouseBox[]> {
  const m = new Map<K, WarehouseBox[]>();
  for (const b of boxes) m.set(key(b), [...(m.get(key(b)) ?? []), b]);
  return m;
}

/**
 * The warehouse as an Excel workbook: a summary, FG and WIP boxes on separate sheets, and box
 * boxes and pieces per rack, side, location (A12), part number and WIP step.
 */
export async function warehouseWorkbook(input: {
  racks: Rack[];
  /** AD areas of the plan (no sides, no positions, capacity not known). */
  areas?: Rack[];
  boxes: WarehouseBox[];
  routes: PartRoutes;
  /** When the file was made, plant time ("2026-11-11 08:30"). */
  generatedAt: string;
}): Promise<Buffer> {
  const { racks, boxes, routes } = input;
  const areas = input.areas ?? [];
  const wb = new ExcelJS.Workbook();
  wb.creator = "IRL Tracking · Almacén";
  const fg = boxes.filter((b) => b.kind === "FG");
  const wip = boxes.filter((b) => b.kind === "WIP");
  const capacity = racks.reduce(
    (s, r) => s + r.sides.length * SIDE_CAPACITY,
    0,
  );
  const description = (p: string | null) =>
    p ? (routes[p]?.description ?? "") : "";
  const stepName = (b: WarehouseBox) =>
    b.partNumber && b.wipStepSeq !== null
      ? (routes[b.partNumber]?.steps.find((s) => s.sequence === b.wipStepSeq)
          ?.processName ?? "")
      : "";

  // Resumen
  const sum = sheet(wb, "Resumen", [
    { header: "Concepto", width: 34 },
    { header: "FG", width: 12 },
    { header: "WIP", width: 12 },
    { header: "Total", width: 12 },
  ]);
  sum.addRows([
    ["Cajas", fg.length, wip.length, boxes.length],
    ["Piezas", pieces(fg).sum, pieces(wip).sum, pieces(boxes).sum],
    ["Cajas sin piezas capturadas", pieces(fg).missing, pieces(wip).missing, pieces(boxes).missing],
    [
      "Cajas incompletas (faltan datos)",
      incomplete(fg),
      incomplete(wip),
      incomplete(boxes),
    ],
    [
      "Números de parte distintos",
      uniq(fg.map((b) => b.partNumber)).length,
      uniq(wip.map((b) => b.partNumber)).length,
      uniq(boxes.map((b) => b.partNumber)).length,
    ],
    [
      "Cajas sin número de parte",
      count(fg.filter((b) => !b.partNumber)),
      count(wip.filter((b) => !b.partNumber)),
      count(boxes.filter((b) => !b.partNumber)),
    ],
    [
      "Shop orders distintas",
      uniq(fg.map((b) => b.shopOrder)).length,
      uniq(wip.map((b) => b.shopOrder)).length,
      uniq(boxes.map((b) => b.shopOrder)).length,
    ],
    [
      "Racks con cajas",
      uniq(fg.map((b) => b.rack)).length,
      uniq(wip.map((b) => b.rack)).length,
      uniq(boxes.map((b) => b.rack)).length,
    ],
    [],
    ["Racks en el plano", "", "", racks.length],
    ["Lados", "", "", racks.reduce((s, r) => s + r.sides.length, 0)],
    [
      `Capacidad (${RACK_POSITIONS} pos × ${BOXES_PER_POSITION} cajas por lado)`,
      "",
      "",
      capacity,
    ],
    [
      "Ocupación",
      pct(fg.length, capacity),
      pct(wip.length, capacity),
      pct(boxes.length, capacity),
    ],
    ["Espacios libres (cajas)", "", "", Math.max(0, capacity - boxes.length)],
    [],
    ["Generado", "", "", input.generatedAt],
  ]);
  sum.eachRow((row) => {
    const name = row.getCell(1).value;
    const fmt = name === "Ocupación" ? "0.0%" : name === "Piezas" ? "#,##0" : null;
    if (fmt) row.eachCell((c, n) => n > 1 && (c.numFmt = fmt));
  });

  // FG / WIP detail
  const detailColumns = (kind: "FG" | "WIP") => [
    { header: "Ubicación", width: 10 },
    { header: "ID caja", width: 9 },
    { header: "N° de parte", width: 18 },
    { header: "Descripción", width: 30 },
    ...(kind === "WIP"
      ? [
          { header: "Paso WIP (secuencia)", width: 10 },
          { header: "Proceso WIP (código)", width: 12 },
          { header: "Proceso WIP (nombre)", width: 24 },
        ]
      : []),
    { header: "Rack", width: 8 },
    { header: "Lado", width: 6 },
    { header: "Posición", width: 9 },
    { header: "Fecha añadida", width: 13 },
    { header: "Días en almacén", width: 10 },
    { header: "Shop order", width: 13 },
    { header: "Fecha shop order", width: 13 },
    { header: "Piezas", width: 10 },
    { header: "Estado", width: 11 },
    { header: "Datos faltantes", width: 40 },
  ];
  const today = input.generatedAt.slice(0, 10);
  const days = (d: string | null) =>
    d ? Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000) : "";
  for (const [kind, list] of [
    ["FG", fg],
    ["WIP", wip],
  ] as const) {
    const ws = sheet(wb, kind, detailColumns(kind));
    const sorted = [...list].sort(
      (a, b) =>
        a.rack.localeCompare(b.rack) ||
        a.side.localeCompare(b.side) ||
        (a.position ?? 99) - (b.position ?? 99) ||
        a.id - b.id,
    );
    for (const b of sorted) {
      const missing = missingFields(b);
      addRow(ws, [
        isArea(b.rack)
          ? b.rack
          : b.position
            ? `${b.side}${b.position}`
            : `${b.side} (sin posición)`,
        b.id,
        b.partNumber ?? "",
        description(b.partNumber),
        ...(kind === "WIP"
          ? [b.wipStepSeq ?? "", b.wipStepCode ?? "", stepName(b)]
          : []),
        b.rack,
        b.side,
        b.position ?? "",
        b.addedOn ?? "",
        days(b.addedOn),
        b.shopOrder ?? "",
        b.shopOrderDate ?? "",
        b.pieces ?? "",
        (missing.length ? "INCOMPLETA" : "Completa") +
          (misplaced(b) ? ` · ⚠ ${misplaced(b)}` : ""),
        missing.join(", "),
      ]);
    }
    totalRow(ws, [
      "TOTAL",
      `${list.length} cajas`,
      ...Array(kind === "WIP" ? 12 : 9).fill(""),
      pieces(list),
    ]);
  }

  // Por rack (rack total + each side)
  const byRack = sheet(wb, "Por rack", [
    { header: "Rack", width: 8 },
    { header: "Lado", width: 8 },
    { header: "Cajas FG", width: 10 },
    { header: "Cajas WIP", width: 10 },
    { header: "Cajas total", width: 10 },
    { header: "Piezas FG", width: 11 },
    { header: "Piezas WIP", width: 11 },
    { header: "Piezas total", width: 11 },
    { header: "Capacidad (cajas)", width: 11 },
    { header: "Libres (cajas)", width: 10 },
    { header: "Ocupación", width: 10 },
    { header: "Posiciones usadas", width: 10 },
    { header: "Posiciones llenas", width: 10 },
    { header: "Posiciones llenas (lista)", width: 24 },
    { header: "Cajas sin posición", width: 10 },
    { header: "Incompletas", width: 10 },
    { header: "N° de parte distintos", width: 10 },
  ]);
  const rackRow = (
    rack: string,
    side: string,
    list: WarehouseBox[],
    /** null = capacity not known (AD areas): those cells stay empty. */
    cap: number | null,
  ) => {
    const perPos = groupBy(
      list.filter((b) => b.position),
      (b) => `${b.side}${b.position}`,
    );
    const full = [...perPos]
      .filter(([, l]) => l.length >= BOXES_PER_POSITION)
      .map(([k]) => k);
    return [
      rack,
      side,
      count(list, "FG"),
      count(list, "WIP"),
      list.length,
      pieces(list.filter((b) => b.kind === "FG")),
      pieces(list.filter((b) => b.kind === "WIP")),
      pieces(list),
      cap ?? "",
      cap === null ? "" : Math.max(0, cap - list.length),
      cap === null ? "" : pct(list.length, cap),
      perPos.size,
      full.length,
      full
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .join(", "),
      list.filter((b) => !b.position).length,
      incomplete(list),
      uniq(list.map((b) => b.partNumber)).length,
    ];
  };
  for (const r of racks) {
    const mine = boxes.filter((b) => b.rack === r.name);
    addRow(byRack, 
      rackRow(r.name, "Todo", mine, r.sides.length * SIDE_CAPACITY),
    ).font = { bold: true };
    for (const s of r.sides)
      addRow(byRack, 
        rackRow(
          r.name,
          s,
          mine.filter((b) => b.side === s),
          SIDE_CAPACITY,
        ),
      );
  }
  // AD areas: one row each (capacity not known yet: left empty)
  for (const a of areas)
    addRow(byRack, 
      rackRow(a.name, "Área", boxes.filter((b) => b.rack === a.name), null),
    );
  const unknownRacks = boxes.filter(
    (b) => ![...racks, ...areas].some((r) => r.name === b.rack),
  );
  if (unknownRacks.length)
    addRow(byRack, rackRow("(fuera del plano)", "", unknownRacks, 0));
  totalRow(byRack, rackRow("TOTAL", "", boxes, capacity));
  byRack.getColumn(11).numFmt = "0.0%";

  // Por número de parte
  const byPart = sheet(wb, "Por número de parte", [
    { header: "N° de parte", width: 18 },
    { header: "Descripción", width: 30 },
    { header: "Cajas FG", width: 10 },
    { header: "Cajas WIP", width: 10 },
    { header: "Cajas total", width: 10 },
    { header: "Piezas FG", width: 11 },
    { header: "Piezas WIP", width: 11 },
    { header: "Piezas total", width: 11 },
    { header: "% de las cajas", width: 10 },
    { header: "Racks", width: 16 },
    { header: "Ubicaciones", width: 40 },
    { header: "Shop orders", width: 30 },
    { header: "Fecha añadida más antigua", width: 13 },
    { header: "Fecha añadida más reciente", width: 13 },
    { header: "Incompletas", width: 10 },
  ]);
  const parts = [...groupBy(boxes, part)].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  for (const [p, list] of parts) {
    const dates = uniq(list.map((b) => b.addedOn));
    addRow(byPart, [
      p,
      description(list[0].partNumber),
      count(list, "FG"),
      count(list, "WIP"),
      list.length,
      pieces(list.filter((b) => b.kind === "FG")),
      pieces(list.filter((b) => b.kind === "WIP")),
      pieces(list),
      pct(list.length, boxes.length),
      uniq(list.map((b) => b.rack)).join(", "),
      uniq(
        list.map((b) =>
          b.position ? `${b.side}${b.position}` : `${b.side}(sin pos.)`,
        ),
      ).join(", "),
      uniq(list.map((b) => b.shopOrder)).join(", "),
      dates[0] ?? "",
      dates.at(-1) ?? "",
      incomplete(list),
    ]);
  }
  totalRow(byPart, [
    "TOTAL",
    "",
    fg.length,
    wip.length,
    boxes.length,
    pieces(fg),
    pieces(wip),
    pieces(boxes),
    1,
  ]);
  byPart.getColumn(9).numFmt = "0.0%";

  // Número de parte × rack × lado
  const partRack = sheet(wb, "Parte por rack", [
    { header: "N° de parte", width: 18 },
    { header: "Rack", width: 8 },
    { header: "Lado", width: 6 },
    { header: "Cajas FG", width: 10 },
    { header: "Cajas WIP", width: 10 },
    { header: "Cajas total", width: 10 },
    { header: "Piezas total", width: 11 },
    { header: "Posiciones", width: 30 },
  ]);
  const prs = [
    ...groupBy(boxes, (b) => `${part(b)}\t${b.rack}\t${b.side}`),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [key, list] of prs) {
    const [p, rack, side] = key.split("\t");
    addRow(partRack, [
      p,
      rack,
      side,
      count(list, "FG"),
      count(list, "WIP"),
      list.length,
      pieces(list),
      [...new Set(list.map((b) => b.position).filter((x) => x !== null))]
        .sort((a, b) => a! - b!)
        .map((n) => `${side}${n}`)
        .join(", "),
    ]);
  }

  // WIP por paso
  const steps = sheet(wb, "WIP por paso", [
    { header: "N° de parte", width: 18 },
    { header: "Paso (secuencia)", width: 10 },
    { header: "Proceso (código)", width: 12 },
    { header: "Proceso (nombre)", width: 26 },
    { header: "Cajas", width: 9 },
    { header: "Piezas", width: 10 },
    { header: "Racks", width: 16 },
  ]);
  const ws2 = [
    ...groupBy(
      wip,
      (b) => `${part(b)}\t${b.wipStepSeq ?? ""}\t${b.wipStepCode ?? ""}`,
    ),
  ].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  for (const [key, list] of ws2) {
    const [p, seq, code] = key.split("\t");
    addRow(steps, [
      p,
      seq ? Number(seq) : "",
      code || "(sin paso)",
      stepName(list[0]),
      list.length,
      pieces(list),
      uniq(list.map((b) => b.rack)).join(", "),
    ]);
  }
  totalRow(steps, ["TOTAL WIP", "", "", "", wip.length, pieces(wip)]);

  // Cajas por ubicación (A12, G12, F30 …)
  const pos = sheet(wb, "Por ubicación", [
    { header: "Ubicación", width: 11 },
    { header: "Rack", width: 8 },
    { header: "Lado", width: 6 },
    { header: "Posición", width: 9 },
    { header: "Cajas FG", width: 9 },
    { header: "Cajas WIP", width: 9 },
    { header: "Cajas total", width: 9 },
    { header: "Piezas", width: 10 },
    { header: "Libres", width: 8 },
    { header: "Estado", width: 11 },
    { header: "N° de parte (cajas)", width: 40 },
    { header: "Shop orders", width: 26 },
    { header: "ID de las cajas", width: 30 },
  ]);
  const byPos = [
    ...groupBy(boxes, (b) => `${b.rack}\t${b.side}\t${b.position ?? ""}`),
  ].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  for (const [key, list] of byPos) {
    const [rack, side, p] = key.split("\t");
    addRow(pos, [
      p ? `${side}${p}` : `${side} (sin posición)`,
      rack,
      side,
      p ? Number(p) : "",
      count(list, "FG"),
      count(list, "WIP"),
      list.length,
      pieces(list),
      p ? Math.max(0, BOXES_PER_POSITION - list.length) : "",
      p
        ? list.length >= BOXES_PER_POSITION
          ? "LLENA"
          : "Con espacio"
        : "Sin posición",
      [...groupBy(list, (b) => `${part(b)} ${b.kind}`)]
        .map(([k, l]) => `${k} ×${l.length}`)
        .join(", "),
      uniq(list.map((b) => b.shopOrder)).join(", "),
      list
        .map((b) => b.id)
        .sort((a, b) => a - b)
        .join(", "),
    ]);
  }
  totalRow(pos, [
    "TOTAL",
    "",
    "",
    "",
    fg.length,
    wip.length,
    boxes.length,
    pieces(boxes),
  ]);

  // Mapa: one row per side, one column per position; the cell = boxes there
  const map = wb.addWorksheet("Mapa de ubicaciones", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 1 }],
  });
  map.columns = [
    { header: "Rack", width: 7 },
    { header: "Lado", width: 6 },
    ...Array.from({ length: RACK_POSITIONS }, (_, i) => ({
      header: String(i + 1),
      width: 5,
    })),
    { header: "Total", width: 7 },
    { header: "FG", width: 6 },
    { header: "WIP", width: 6 },
    { header: "Sin pos.", width: 7 },
    { header: "Piezas", width: 9 },
  ];
  map
    .getRow(1)
    .eachCell(
      (c) => (c.style = { ...HEAD, alignment: { horizontal: "center" } }),
    );
  const fill = (argb: string): ExcelJS.Fill => ({
    type: "pattern",
    pattern: "solid",
    fgColor: { argb },
  });
  const COLOR = { FG: "FFBBF7D0", WIP: "FFFDE68A", MIX: "FFBFDBFE" };
  for (const r of racks)
    for (const side of r.sides) {
      const here = boxes.filter((b) => b.rack === r.name && b.side === side);
      const row = map.addRow([
        r.name,
        side,
        ...Array.from({ length: RACK_POSITIONS }, (_, i) => {
          const n = here.filter((b) => b.position === i + 1).length;
          return n || "";
        }),
        here.length,
        count(here, "FG"),
        count(here, "WIP"),
        here.filter((b) => !b.position).length || "",
        pieces(here).sum,
      ]);
      for (let i = 1; i <= RACK_POSITIONS; i++) {
        const at = here.filter((b) => b.position === i);
        if (!at.length) continue;
        const c = row.getCell(i + 2);
        const kinds = new Set(at.map((b) => b.kind));
        c.fill = fill(kinds.size > 1 ? COLOR.MIX : COLOR[at[0].kind]);
        c.alignment = { horizontal: "center" };
        if (at.length >= BOXES_PER_POSITION)
          c.font = { bold: true, color: { argb: "FFB91C1C" } };
        const pz = pieces(at);
        c.note = `${side}${i}: ${[...groupBy(at, (b) => `${part(b)} ${b.kind}`)]
          .map(([k, l]) => `${k} ×${l.length}`)
          .join("\n")}\n${pz.sum.toLocaleString("es-MX")} piezas${
          pz.missing ? ` (${pz.missing} caja${pz.missing > 1 ? "s" : ""} sin piezas)` : ""
        }`;
      }
      row.getCell(RACK_POSITIONS + 3).font = { bold: true };
    }
  map.addRow([]);
  for (const [text, argb] of [
    ["Solo FG", COLOR.FG],
    ["Solo WIP", COLOR.WIP],
    ["FG y WIP juntas", COLOR.MIX],
  ] as const) {
    const row = map.addRow(["", text]);
    row.getCell(1).fill = fill(argb);
  }
  map.addRow([
    "",
    `Número = cajas en esa posición (máx. ${BOXES_PER_POSITION}); rojo = llena. Pasa el cursor por la celda para ver los números de parte y las piezas.`,
  ]);

  // Incompletas
  const inc = sheet(wb, "Incompletas", [
    { header: "ID caja", width: 9 },
    { header: "WIP / FG", width: 8 },
    { header: "N° de parte", width: 18 },
    { header: "Rack", width: 8 },
    { header: "Lado", width: 6 },
    { header: "Posición", width: 9 },
    { header: "Datos faltantes", width: 50 },
  ]);
  for (const b of boxes) {
    const missing = missingFields(b);
    if (missing.length)
      inc.addRow([
        b.id,
        b.kind,
        b.partNumber ?? "",
        b.rack,
        b.side,
        b.position ?? "",
        missing.join(", "),
      ]);
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
