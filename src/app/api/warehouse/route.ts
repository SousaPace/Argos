import type { NextRequest } from "next/server";
import { atlasDb } from "@/atlas/db";
import { getPartRoutes } from "@/atlas/part-route-query";
import { historyDb, PLANT_TIME_ZONE } from "@/history/db";
import { getOfficialPlan } from "@/plant-map/official-layout";
import { areasFromLayout, racksFromLayout } from "@/warehouse/racks";
import { addBoxes, boxesAt, listBoxes, removeBox, updateBox } from "@/warehouse/store";
import { validateBox, type BoxInput } from "@/warehouse/validate";
import { denied } from "@/auth/session";

/**
 * Boxes of the finished goods warehouse, captured on /almacen.
 * GET → boxes in the warehouse now. POST → add boxes. PATCH ?id= → correct one. DELETE ?id=&reason= → mark a wrong capture
 * as removed. No key since 2026-11-04 (the plant asked to drop it); every removal keeps its reason.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await listBoxes(historyDb()));
}

/** Validates a box as typed; `exceptId` = the box being edited (not counted in its position). */
async function check(input: BoxInput | null, exceptId = 0) {
  if (!input || typeof input !== "object") return { errors: ["Datos inválidos."] };
  const plan = await getOfficialPlan();
  // the lettered racks and the AD areas: both are places a box can be captured in
  const racks = plan ? [...racksFromLayout(plan.layout), ...areasFromLayout(plan.layout)] : [];
  const partNumber = String(input.partNumber ?? "").trim();
  const routes = partNumber ? await getPartRoutes(atlasDb(), [partNumber]) : {};
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: PLANT_TIME_ZONE }).format(new Date());
  const position = Number(input.position);
  const occupied =
    String(input.position ?? "").trim() && Number.isInteger(position)
      ? await boxesAt(
          historyDb(),
          String(input.rack ?? ""),
          String(input.side ?? ""),
          position,
          exceptId,
        )
      : 0;
  return validateBox(
    {
      kind: String(input.kind ?? ""),
      partNumber,
      wipStep: String(input.wipStep ?? ""),
      rack: String(input.rack ?? ""),
      side: String(input.side ?? ""),
      position: String(input.position ?? ""),
      pieces: String(input.pieces ?? ""),
      addedOn: String(input.addedOn ?? ""),
      shopOrder: String(input.shopOrder ?? ""),
      shopOrderDate: String(input.shopOrderDate ?? ""),
      copies: exceptId ? 1 : Number(input.copies ?? 1),
    },
    { racks, route: routes[partNumber], today, occupied },
  );
}

export async function POST(request: NextRequest) {
  const no = await denied("warehouse.edit");
  if (no) return no;
  const checked = await check(await request.json().catch(() => null));
  if ("errors" in checked) return Response.json(checked, { status: 400 });
  const ids = await addBoxes(historyDb(), checked.value);
  return Response.json({ ok: true, ids });
}

/** PATCH ?id= → corrects that box with the data sent (same checks as adding one). */
export async function PATCH(request: NextRequest) {
  const no = await denied("warehouse.edit");
  if (no) return no;
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0)
    return Response.json({ errors: ["Caja inválida."] }, { status: 400 });
  const checked = await check(await request.json().catch(() => null), id);
  if ("errors" in checked) return Response.json(checked, { status: 400 });
  return (await updateBox(historyDb(), id, checked.value))
    ? Response.json({ ok: true, ids: [id] })
    : Response.json({ errors: ["Esa caja ya no está en la lista."] }, { status: 404 });
}

export async function DELETE(request: NextRequest) {
  const no = await denied("warehouse.edit");
  if (no) return no;
  const id = Number(request.nextUrl.searchParams.get("id"));
  const reason = (request.nextUrl.searchParams.get("reason") ?? "").trim();
  if (!Number.isInteger(id) || id <= 0)
    return Response.json({ error: "Caja inválida." }, { status: 400 });
  if (!reason) return Response.json({ error: "Escribe por qué se borra." }, { status: 400 });
  return (await removeBox(historyDb(), id, reason))
    ? Response.json({ ok: true })
    : Response.json({ error: "Esa caja ya no está en la lista." }, { status: 404 });
}
