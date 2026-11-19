/**
 * WHY a machine makes scrap, from Symphony's per-shot data (2026-11-17, plant request; shown only
 * when the current shift's scrap is over SCRAP_CAUSE_RATE). Every shot carries its status — OK,
 * out of process, or made with the machine in Fault — and the monitored parameters it broke
 * (`viol`: +1 / +2 above the warning / alarm limit, -1 / -2 below). Two causes are told apart:
 * - "falla": the shots are normal but made while the machine signals Fault, so Symphony counts them
 *   as scrap (the fix is the machine's alarm or its signal, not the process);
 * - "proceso": a named parameter out of its limits (biscuit length, cycle time…).
 * Pure: client-safe. The reading lives in ./scrap-cause-fetch.
 */
import { shiftCounts } from "./shifts";
import type { MachineStatus } from "./status";

/** Current shift's scrap above this → look for the cause. */
export const SCRAP_CAUSE_RATE = 0.5;
export const SCRAP_CAUSE_MIN_SHOTS = 20;
/** Shots read back (about the last hour at ~30 s cycles). */
export const SCRAP_CAUSE_SHOTS = 100;
/** Share of the scrap shots that names the cause; below it on both sides it is "mixto". */
const DOMINANT = 0.8;
/** A parameter is listed when it is broken in at least this share of the scrap shots. */
const PARAM_MIN_SHARE = 0.2;

/** Shot status codes of Symphony's per-shot data (same as the machine status colors). */
const SHOT_OK = 1;
const SHOT_PROCESS = 2;
const SHOT_FAULT = 3;

export type RawShot = { sc: number; sT: number; viol?: { nm: string; st: number }[] | null };

/** One monitored parameter's limits and values (`GetSpcByShots`). */
export type ParamSeries = {
  id: string;
  limits: {
    lowAlarm: number | null;
    lowWarn: number | null;
    highWarn: number | null;
    highAlarm: number | null;
  };
  precision: number;
  /** Shot counter → value. */
  values: Map<number, number>;
};

export type ScrapParam = {
  id: string;
  label: string;
  direction: "alto" | "bajo";
  /** Scrap shots that broke it. */
  shots: number;
  /** Any of them past the alarm limit (not only the warning one). */
  alarm: boolean;
  /** Median value over those shots, and the warning / alarm limits on that side (null = none). */
  value: number | null;
  warnLimit: number | null;
  alarmLimit: number | null;
  precision: number;
};

export type ScrapCause = {
  ser: string;
  kind: "falla" | "proceso" | "mixto";
  /** Shots read, and how many of them were scrap (not OK). */
  shots: number;
  scrapShots: number;
  faultShots: number;
  processShots: number;
  /** Scrap shots with a status Symphony does not document (e.g. 5). */
  otherShots: number;
  params: ScrapParam[];
};

const LABELS: Record<string, string> = {
  SA_AvgIntensPrs: "presión de intensificación",
  SA_BiscuitLength: "largo de galleta",
  SA_EndOfShotPos: "posición de fin de disparo",
  SA_IntRiseTime: "tiempo de subida de intensificación",
  SA_VelWin1Average: "velocidad lenta",
  SA_VelWin2Average: "velocidad intermedia",
  SA_VelWin3Average: "velocidad rápida",
  SYS_CycleTime: "tiempo de ciclo",
};
export const paramLabel = (id: string) => LABELS[id] ?? id;

/** The current shift's scrap rate when it is over SCRAP_CAUSE_RATE, null otherwise. */
export function needsCause(m: MachineStatus, hour: number): number | null {
  const { current } = shiftCounts(m.detail.hourlyShots, m.detail.hourlyScrap, hour);
  if (current.total < SCRAP_CAUSE_MIN_SHOTS) return null;
  const rate = current.scrap / current.total;
  return rate > SCRAP_CAUSE_RATE ? rate : null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Which parameters to read limits and values for (broken often enough among the scrap shots). */
export function brokenParams(shots: RawShot[]): string[] {
  const scrap = shots.filter((s) => s.sT !== SHOT_OK);
  const count = new Map<string, number>();
  for (const s of scrap)
    for (const id of new Set((s.viol ?? []).map((v) => v.nm)))
      count.set(id, (count.get(id) ?? 0) + 1);
  return [...count]
    .filter(([, n]) => n >= Math.max(1, scrap.length * PARAM_MIN_SHARE))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

export function classifyScrap(ser: string, shots: RawShot[], series: ParamSeries[]): ScrapCause {
  const scrap = shots.filter((s) => s.sT !== SHOT_OK);
  const faultShots = scrap.filter((s) => s.sT === SHOT_FAULT).length;
  const processShots = scrap.filter((s) => s.sT === SHOT_PROCESS).length;
  const otherShots = scrap.length - faultShots - processShots;
  const kind =
    scrap.length && faultShots / scrap.length >= DOMINANT
      ? "falla"
      : scrap.length && processShots / scrap.length >= DOMINANT
        ? "proceso"
        : "mixto";

  const params: ScrapParam[] = [];
  for (const id of brokenParams(shots)) {
    const hits = scrap.flatMap((s) =>
      (s.viol ?? []).filter((v) => v.nm === id).map((v) => ({ sc: s.sc, st: v.st })),
    );
    // the way most of them broke it
    const up = hits.filter((h) => h.st > 0).length;
    const direction = up >= hits.length - up ? "alto" : "bajo";
    const mine = hits.filter((h) => (direction === "alto" ? h.st > 0 : h.st < 0));
    const alarm = mine.some((h) => Math.abs(h.st) >= 2);
    const p = series.find((x) => x.id === id);
    const value = p ? median(mine.flatMap((h) => p.values.get(h.sc) ?? [])) : null;
    const l = p?.limits;
    params.push({
      id,
      label: paramLabel(id),
      direction,
      shots: new Set(mine.map((h) => h.sc)).size,
      alarm,
      value,
      warnLimit: (direction === "alto" ? l?.highWarn : l?.lowWarn) ?? null,
      alarmLimit: (direction === "alto" ? l?.highAlarm : l?.lowAlarm) ?? null,
      precision: p?.precision ?? 2,
    });
  }
  return {
    ser,
    kind,
    shots: shots.length,
    scrapShots: scrap.length,
    faultShots,
    processShots,
    otherShots,
    params,
  };
}

/** A few words for the alert line, e.g. "por falla activa" or "largo de galleta alto". */
export function causeHeadline(c: ScrapCause): string {
  const top = c.params[0];
  const param = top ? `${top.label} ${top.direction}` : null;
  if (c.kind === "falla") return "por falla activa";
  if (c.kind === "proceso") return param ?? "fuera de proceso";
  return param ? `falla + ${param}` : "falla + fuera de proceso";
}
