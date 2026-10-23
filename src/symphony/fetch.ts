import type { MachineFeed } from "./status";

/**
 * No "server-only" here so the history collector (a plain Node script) can use it too; the app
 * imports it through ./client, which carries that guard.
 *
 * Reads the die cast monitoring service READ-ONLY: the same `GetSummaryUpdate` call its own screen
 * makes every 5 s (status, the per-machine detail its panel shows and the plant totals). Returns
 * null when it is not configured or does not answer (the map then shows the machines without
 * status instead of failing).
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
  mk: string | null;
  mdl: string | null;
  sc: number;
  dieId: string | null;
  cust: string | null;
  avCt: number;
  std: number;
  qual: number;
  oEE: number;
  nOk: number;
  nP: number;
  nF: number;
  hSh?: number[];
  hSch?: number[];
  hSth?: number[];
  dSh?: number[];
  dSch?: number[];
};

type RawSummary = {
  sHr?: number;
  aP?: number;
  aQ?: number;
  aO?: number;
  hSh?: number[];
  hSch?: number[];
  hSth?: number[];
  dSh?: number[];
  dSch?: number[];
  dSth?: number[];
  machs?: (RawMachine | null)[];
};

/** "/Date(1792594980555)/" → ISO; the service uses negative dates for "never". */
function aspNetDate(value: string): string | null {
  const ms = Number(/-?\d+/.exec(value)?.[0]);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

const clean = (v: string | null) => (v && !/^(N\/?A)$/i.test(v.trim()) ? v.trim() : null);

const nums = (v: number[] | undefined, n: number) =>
  Array.from({ length: n }, (_, i) => Number(v?.[i]) || 0);

/** Fallback when the service omits its hour: current hour in the plant's time zone. */
function plantHour(): number {
  const h = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.PLANT_TIME_ZONE ?? "America/Mexico_City",
    hour: "numeric",
    hourCycle: "h23",
  }).format(new Date());
  return Number(h) % 24;
}

export async function getMachineStatus(): Promise<MachineFeed | null> {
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
    const body = (await res.json()) as { d?: RawSummary };
    const d = body.d ?? {};
    const machines = (d.machs ?? [])
      .flatMap((m) => (m ? [m] : []))
      .map((m) => ({
        ser: m.ser,
        name: m.nm,
        status: m.st,
        mode: m.md,
        cycleTime: m.lTm,
        perf: m.perf,
        lastShot: aspNetDate(m.lS),
        part: clean(m.pNum),
        partName: clean(m.pNme),
        detail: {
          make: clean(m.mk),
          model: clean(m.mdl),
          shotCount: m.sc,
          dieId: clean(m.dieId),
          customer: clean(m.cust),
          avgCycleTime: m.avCt,
          standardPerHour: m.std,
          quality: Number(m.qual) || 0,
          oee: Number(m.oEE) || 0,
          ok: m.nOk,
          outOfProcess: m.nP,
          faulted: m.nF,
          hourlyShots: nums(m.hSh, 24),
          hourlyScrap: nums(m.hSch, 24),
          hourlyStartup: nums(m.hSth, 24),
          dailyShots: nums(m.dSh, 10),
          dailyScrap: nums(m.dSch, 10),
        },
      }));
    const plant = {
      hourlyShots: nums(d.hSh, 24),
      hourlyScrap: nums(d.hSch, 24),
      hourlyStartup: nums(d.hSth, 24),
      dailyShots: nums(d.dSh, 10),
      dailyScrap: nums(d.dSch, 10),
      dailyStartup: nums(d.dSth, 10),
      avgPerformance: Number(d.aP) || 0,
      avgQuality: Number(d.aQ) || 0,
      avgOee: Number(d.aO) || 0,
    };
    return { hour: d.sHr ?? plantHour(), machines, plant };
  } catch {
    return null;
  }
}
