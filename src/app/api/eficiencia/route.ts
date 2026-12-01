import { parseShift } from "@/eficiencia/shift";

/**
 * The finishing tables' efficiency for the running shift, read from the Eficiencia app over HTTP
 * (EFICIENCIA_URL, e.g. http://localhost:3001 here or the server's URL later: Argos never reads its
 * database). The map polls this on its own, so a slow or absent Eficiencia never holds the map.
 * → { shift, detailUrl } ; shift null = no answer / not configured / unknown contract version.
 * detailUrl = EFICIENCIA_PUBLIC_URL, the board's address as the plant's PCs can open it; unset
 * (2026-11-05: port 3001 is not open to the network yet) = the map shows no link.
 */
export const dynamic = "force-dynamic";

/** Eficiencia on /mnt/c in dev answers in 1–6 s; under `next start` it is far faster. */
const TIMEOUT_MS = 9_000;

export async function GET() {
  const base = process.env.EFICIENCIA_URL;
  const detailUrl = process.env.EFICIENCIA_PUBLIC_URL || null;
  if (!base) return Response.json({ shift: null, detailUrl, error: "sin EFICIENCIA_URL" });
  try {
    const res = await fetch(new URL("/api/turno-actual", base), {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const shift = res.ok ? parseShift(await res.json()) : null;
    return Response.json(
      { shift, detailUrl, error: shift ? null : `respuesta ${res.status}` },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return Response.json({
      shift: null,
      detailUrl,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}
