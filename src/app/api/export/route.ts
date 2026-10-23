import type { NextRequest } from "next/server";
import { addDays } from "@/history/analytics";
import { productionWorkbook } from "@/history/export-xlsx";
import { statistics } from "@/history/statistics";
import { getMachineStatus } from "@/symphony/client";

/**
 * Production workbook download: GET /api/export?rango=90 (30 | 90 | 365 | todo).
 * Report + forecast over the selected range of closed production days; the raw data sheets cover
 * the same range up to the day in progress.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rango = request.nextUrl.searchParams.get("rango") ?? "90";
  const [s, live] = await Promise.all([statistics(rango), getMachineStatus()]);
  const exportRange = { from: s.range.from, to: s.today?.day ?? addDays(s.range.to, 1) };
  const body = await productionWorkbook(s, live, exportRange);
  const name = `produccion_${s.range.from}_a_${exportRange.to}.xlsx`;
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
