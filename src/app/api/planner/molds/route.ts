import type { NextRequest } from "next/server";
import { historyDb } from "@/history/db";
import { PLANNER_MACHINES } from "@/planner/machines";
import { deleteMachineRate, saveManualMold, upsertMachineRate } from "@/planner/store";
import { denied } from "@/auth/session";

/**
 * Mold figures corrected by hand on /planeador (saved as 'manual': imports never overwrite them).
 * PUT { dieId, partNumbers, cavities, shotsPerHour } → the mold's default figures.
 * PUT { dieId, machine, cavities, shotsPerHour } → its figures on one machine.
 * DELETE ?die=&machine= → drop a machine's own figures (the mold's default applies again).
 */
export const dynamic = "force-dynamic";

const positive = (v: unknown) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

export async function PUT(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const dieId = String(b?.dieId ?? "").trim();
  const cavities = positive(b?.cavities);
  const shotsPerHour = positive(b?.shotsPerHour);
  const errors: string[] = [];
  if (!dieId) errors.push("Falta el número de molde.");
  if (Number.isNaN(cavities) || (cavities !== null && !Number.isInteger(cavities)))
    errors.push("Las cavidades deben ser un número entero mayor que 0.");
  if (Number.isNaN(shotsPerHour))
    errors.push("Los tiros por hora deben ser un número mayor que 0.");
  const machine = b?.machine ? String(b.machine) : null;
  if (machine) {
    if (!PLANNER_MACHINES.includes(machine)) errors.push(`No existe la máquina ${machine}.`);
    if (cavities === null || shotsPerHour === null)
      errors.push("Para una máquina se necesitan cavidades y tiros por hora.");
  }
  if (errors.length) return Response.json({ errors }, { status: 400 });
  if (machine)
    await upsertMachineRate(historyDb(), {
      dieId,
      machine,
      cavities: cavities!,
      shotsPerHour: shotsPerHour!,
      source: "manual",
    });
  else
    await saveManualMold(historyDb(), {
      dieId,
      partNumbers: Array.isArray(b?.partNumbers)
        ? [...new Set(b.partNumbers.map((p) => String(p).trim()).filter(Boolean))]
        : [],
      cavities,
      shotsPerHour,
    });
  return Response.json({ dieId });
}

export async function DELETE(request: NextRequest) {
  const no = await denied("planner.edit");
  if (no) return no;
  const die = request.nextUrl.searchParams.get("die") ?? "";
  const machine = request.nextUrl.searchParams.get("machine") ?? "";
  if (!die || !machine)
    return Response.json({ error: "Faltan ?die= y ?machine=" }, { status: 400 });
  await deleteMachineRate(historyDb(), die, machine);
  return Response.json({ dieId: die });
}
