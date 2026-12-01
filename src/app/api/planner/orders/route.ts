import type { NextRequest } from "next/server";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { plantToday } from "@/planner/calendar";
import { addOrders, removeOrder, updateOrder } from "@/planner/store";
import { validateOrder, type OrderInput } from "@/planner/validate";
import { denied } from "@/auth/session";

/**
 * Orders of the machine planner (/planeador). POST → add one, or, with `split: [{ machine,
 * quantity }]`, one per machine (an order split among machines). PATCH ?id= → correct it.
 * DELETE ?id=&reason= → take it out of the plan (finished, cancelled…); it is kept with its reason.
 */
export const dynamic = "force-dynamic";

type Body = Partial<OrderInput> & { split?: unknown };

function check(body: Body | null) {
  if (!body || typeof body !== "object") return { errors: ["Datos inválidos."] };
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return validateOrder(
    {
      partNumber: s(body.partNumber),
      dieId: s(body.dieId),
      quantity: s(body.quantity),
      urgency: s(body.urgency),
      dueDate: s(body.dueDate),
      machine: s(body.machine),
      startOn: s(body.startOn),
      startTime: s(body.startTime),
      note: s(body.note),
    },
    plantToday(PLANT_TIME_ZONE),
  );
}

export async function POST(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const body = (await request.json().catch(() => null)) as Body | null;
  const parts = Array.isArray(body?.split) ? (body.split as Record<string, unknown>[]) : null;
  if (!parts) {
    const checked = check(body);
    if ("errors" in checked) return Response.json(checked, { status: 400 });
    return Response.json({ ids: await addOrders(historyDb(), [checked.value]) });
  }
  // a split: the same order once per machine, each with its own quantity (0 = left out)
  const values = [];
  const errors = new Set<string>();
  for (const p of parts.filter((p) => Number(p?.quantity) !== 0)) {
    const checked = check({
      ...body,
      machine: String(p?.machine ?? ""),
      quantity: String(p?.quantity ?? ""),
    });
    if ("errors" in checked) checked.errors.forEach((e) => errors.add(e));
    else if (!checked.value.machine) errors.add("Cada parte del reparto necesita máquina.");
    else values.push(checked.value);
  }
  if (!errors.size && values.length < 2)
    errors.add("Un reparto necesita al menos 2 máquinas con piezas.");
  if (new Set(values.map((v) => v.machine)).size !== values.length)
    errors.add("Una máquina está repetida.");
  if (errors.size) return Response.json({ errors: [...errors] }, { status: 400 });
  return Response.json({ ids: await addOrders(historyDb(), values) });
}

export async function PATCH(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0)
    return Response.json({ error: "Falta ?id=" }, { status: 400 });
  const checked = check(await request.json().catch(() => null));
  if ("errors" in checked) return Response.json(checked, { status: 400 });
  const ok = await updateOrder(historyDb(), id, checked.value);
  return ok
    ? Response.json({ id })
    : Response.json({ error: "No existe la orden" }, { status: 404 });
}

export async function DELETE(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const id = Number(request.nextUrl.searchParams.get("id"));
  const reason = request.nextUrl.searchParams.get("reason")?.trim() ?? "";
  if (!Number.isInteger(id) || id <= 0 || !reason)
    return Response.json({ error: "Faltan ?id= y ?reason=" }, { status: 400 });
  const ok = await removeOrder(historyDb(), id, reason);
  return ok
    ? Response.json({ id })
    : Response.json({ error: "No existe la orden" }, { status: 404 });
}
