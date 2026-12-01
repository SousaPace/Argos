import type { NextRequest } from "next/server";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { plantToday } from "@/planner/calendar";
import { parseErpSchedule, planImport } from "@/planner/erp-schedule";
import { readFirstSheet } from "@/planner/read-xlsx";
import { addImported, plannedShopOrders } from "@/planner/store";
import { denied } from "@/auth/session";

/**
 * Imports the ERP's "Molding Schedule report" (Schedule By Date By Operation, .xlsx) into the plan.
 * Form fields: file, mode = "preview" (nothing is saved) | "apply". Only die cast rows (42H…) with
 * pieces still to make; a shop order already in the plan is left as it is. The report has no due
 * date nor urgency: imported orders come with urgency Media and no due date, to fill in.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File))
    return Response.json({ error: "Falta el archivo." }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name))
    return Response.json(
      { error: "Sube el reporte como .xlsx (si es .xls, ábrelo en Excel y guárdalo como .xlsx)." },
      { status: 400 },
    );
  let rows: unknown[][];
  try {
    rows = await readFirstSheet(await file.arrayBuffer());
  } catch {
    return Response.json({ error: "No se pudo leer el Excel." }, { status: 400 });
  }
  let plan;
  try {
    plan = planImport(parseErpSchedule(rows), await plannedShopOrders(historyDb()));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
  const today = plantToday(PLANT_TIME_ZONE);
  if (form?.get("mode") === "apply")
    await addImported(
      historyDb(),
      plan.add.map((r) => ({
        partNumber: r.partNumber,
        dieId: r.dieId,
        quantity: r.toMake,
        urgency: "media",
        dueDate: null,
        machine: r.machine,
        // an order the report started in the past runs from today
        startOn: r.startDate && r.startDate > today ? r.startDate : today,
        startTime: r.startDate && r.startDate > today ? r.startTime : null,
        note: `${r.description} · SO ${r.shopOrder} · del Molding Schedule (${r.scheduled} programadas, faltan ${r.toMake})`,
        shopOrder: r.shopOrder,
      })),
    );
  const why = new Map<string, number>();
  for (const s of plan.skipped) why.set(s.why, (why.get(s.why) ?? 0) + 1);
  return Response.json({
    applied: form?.get("mode") === "apply",
    add: plan.add,
    existing: plan.existing.map((r) => r.shopOrder),
    skipped: [...why].map(([reason, count]) => ({ reason, count })),
  });
}
