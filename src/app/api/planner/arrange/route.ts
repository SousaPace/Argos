import type { NextRequest } from "next/server";
import { historyDb } from "@/history/db";
import { PLANNER_MACHINES } from "@/planner/machines";
import type { Arrangement } from "@/planner/schedule";
import { arrangeOrders, arrangeWithSnapshot } from "@/planner/store";
import { denied } from "@/auth/session";

/**
 * Moves orders between machines and days in one go: a drag and drop, the recommended plan, or an
 * undo of it. Body: { moves: [{ id, machine, startOn, startTime, seq }], snapshot? }. With
 * `snapshot: { label, moves }` (the recommended plan) the schedule as it was is saved first, so
 * "Regresar a la programación anterior" can put it back later (/api/planner/snapshot).
 */
export const dynamic = "force-dynamic";

function parseMoves(raw: unknown): Arrangement[] | string {
  if (!Array.isArray(raw) || raw.length > 2000) return "Datos inválidos.";
  const moves: Arrangement[] = [];
  for (const m of raw as Record<string, unknown>[]) {
    const id = Number(m?.id);
    const seq = Number(m?.seq ?? 0);
    const machine = m?.machine === null ? null : String(m?.machine ?? "");
    const startOn = m?.startOn === null ? null : String(m?.startOn ?? "");
    const startTime = m?.startTime ? String(m.startTime) : null;
    if (
      !Number.isInteger(id) ||
      !Number.isInteger(seq) ||
      (machine !== null && !PLANNER_MACHINES.includes(machine)) ||
      (startOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(startOn)) ||
      (startTime !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))
    )
      return `Movimiento inválido: ${JSON.stringify(m)}`;
    moves.push({ id, machine, startOn, startTime, seq });
  }
  return moves;
}

export async function POST(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const body = (await request.json().catch(() => null)) as {
    moves?: unknown;
    snapshot?: { label?: unknown; moves?: unknown };
  } | null;
  const moves = parseMoves(body?.moves);
  if (typeof moves === "string") return Response.json({ error: moves }, { status: 400 });
  if (body?.snapshot) {
    const before = parseMoves(body.snapshot.moves);
    if (typeof before === "string") return Response.json({ error: before }, { status: 400 });
    const label = String(body.snapshot.label ?? "Programación anterior").slice(0, 200);
    await arrangeWithSnapshot(historyDb(), moves, { label, moves: before });
  } else await arrangeOrders(historyDb(), moves);
  return Response.json({ moved: moves.length });
}
