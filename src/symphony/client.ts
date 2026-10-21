import "server-only";
import type { MachineStatus } from "./status";

/**
 * Reads the die cast monitoring service READ-ONLY: the same `GetSummaryUpdate` call its own screen
 * makes every 5 s. Returns null when it is not configured or does not answer (the map then shows
 * the machines without status instead of failing).
 */
const TIMEOUT_MS = 5000;

type RawMachine = {
  ser: string;
  nm: string;
  st: number;
  md: number;
  lTm: number;
  perf: number;
  lS: string;
  pNum: string | null;
  pNme: string | null;
};

/** "/Date(1792594980555)/" → ISO; the service uses negative dates for "never". */
function aspNetDate(value: string): string | null {
  const ms = Number(/-?\d+/.exec(value)?.[0]);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

const clean = (v: string | null) => (v && !/^(N\/?A)$/i.test(v.trim()) ? v.trim() : null);

export async function getMachineStatus(): Promise<MachineStatus[] | null> {
  const base = process.env.SYMPHONY_URL;
  if (!base) return null;
  try {
    const res = await fetch(new URL("OverviewMethods.asmx/GetSummaryUpdate", base), {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ pLastDataRevLevel: 1 }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { d?: { machs?: RawMachine[] } };
    return (body.d?.machs ?? []).map((m) => ({
      ser: m.ser,
      name: m.nm,
      status: m.st,
      mode: m.md,
      cycleTime: m.lTm,
      perf: m.perf,
      lastShot: aspNetDate(m.lS),
      part: clean(m.pNum),
      partName: clean(m.pNme),
    }));
  } catch {
    return null;
  }
}
