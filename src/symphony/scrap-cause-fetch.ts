/**
 * Reads, READ-ONLY, the per-shot data Symphony's own machine detail page shows
 * (`DetailMethods.asmx`: GetSpcProductionDataByCount for the last shots' status and broken
 * parameters, GetSpcByShots for those parameters' values and limits) and classifies the scrap
 * (./scrap-cause). Each answers in well under a second. Only machines over the scrap threshold are
 * read, and each answer is kept a minute so the map's 15 s refresh does not ask again every time.
 */
import type { MachineFeed } from "./status";
import {
  SCRAP_CAUSE_SHOTS,
  brokenParams,
  classifyScrap,
  needsCause,
  type ParamSeries,
  type RawShot,
  type ScrapCause,
} from "./scrap-cause";

const TIMEOUT_MS = 5000;
const KEEP_MS = 60_000;
const cache = new Map<string, { at: number; cause: ScrapCause | null }>();

async function call<T>(base: string, method: string, body: object): Promise<T | null> {
  try {
    const res = await fetch(new URL(`DetailMethods.asmx/${method}`, base), {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return ((await res.json()) as { d?: T }).d ?? null;
  } catch {
    return null;
  }
}

type RawSeries = {
  id: string[];
  prec: number[];
  haE: boolean[];
  haV: number[];
  hwE: boolean[];
  hwV: number[];
  lwE: boolean[];
  lwV: number[];
  laE: boolean[];
  laV: number[];
  spcValues: { v: number[]; sc: number }[];
};

/** One series per parameter out of GetSpcByShots' parallel arrays. */
export function seriesFrom(raw: RawSeries): ParamSeries[] {
  const limit = (enabled: boolean[] | null, values: number[] | null, i: number) =>
    enabled?.[i] && Number.isFinite(values?.[i]) ? values![i] : null;
  return raw.id.map((id, i) => ({
    id,
    precision: raw.prec?.[i] ?? 2,
    limits: {
      lowAlarm: limit(raw.laE, raw.laV, i),
      lowWarn: limit(raw.lwE, raw.lwV, i),
      highWarn: limit(raw.hwE, raw.hwV, i),
      highAlarm: limit(raw.haE, raw.haV, i),
    },
    values: new Map(
      (raw.spcValues ?? []).flatMap((s) => (Number.isFinite(s.v?.[i]) ? [[s.sc, s.v[i]]] : [])),
    ),
  }));
}

async function readCause(base: string, ser: string): Promise<ScrapCause | null> {
  const shots = await call<RawShot[]>(base, "GetSpcProductionDataByCount", {
    pSerialNumber: ser,
    pCount: SCRAP_CAUSE_SHOTS,
  });
  if (!shots?.length) return null;
  const ids = brokenParams(shots);
  const raw = ids.length
    ? await call<RawSeries>(base, "GetSpcByShots", {
        pSerialNumber: ser,
        pParameterId: ids,
        pNumShots: SCRAP_CAUSE_SHOTS,
      })
    : null;
  return classifyScrap(ser, shots, raw ? seriesFrom(raw) : []);
}

/** The scrap cause of every machine over the threshold, by serial (missing = could not be read). */
export async function getScrapCauses(
  feed: MachineFeed | null,
): Promise<Record<string, ScrapCause>> {
  const base = process.env.SYMPHONY_URL;
  if (!base || !feed) return {};
  const now = Date.now();
  const wanted = feed.machines.filter((m) => needsCause(m, feed.hour) !== null).map((m) => m.ser);
  const found = await Promise.all(
    [...new Set(wanted)].map(async (ser) => {
      const kept = cache.get(ser);
      if (kept && now - kept.at < KEEP_MS) return kept.cause;
      const cause = await readCause(base, ser);
      cache.set(ser, { at: now, cause });
      return cause;
    }),
  );
  return Object.fromEntries(found.flatMap((c) => (c ? [[c.ser, c]] : [])));
}
