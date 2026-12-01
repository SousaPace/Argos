import type { NextRequest } from "next/server";
import { historyDb } from "@/history/db";
import { restoreSnapshot } from "@/planner/store";
import { denied } from "@/auth/session";

/**
 * "Regresar a la programación anterior": puts every order back where it was right before the
 * recommended plan was applied. Body: { id } of the saved schedule (planner_snapshot).
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id)) return Response.json({ error: "Datos inválidos." }, { status: 400 });
  const moved = await restoreSnapshot(historyDb(), id);
  if (moved === null)
    return Response.json({ error: "Esa programación ya se regresó o no existe." }, { status: 409 });
  return Response.json({ moved });
}
