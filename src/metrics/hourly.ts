/**
 * Shots and scrap from the live feed's hourly history (machine_hour), with capture measured per
 * EXPECTED MACHINE-HOUR: every machine of the universe is expected once per clock hour of the
 * window. A saved row with 0 shots is a captured hour (the machine did not shoot); a missing row is
 * an uncaptured hour (unknown) and is never read as 0. Pure: client-safe.
 */
import { SEMANTICS, type Capture, type Measured, type Provenance } from "./quality";

/** scrap null = unknown: hour recovered from Symphony's per-shot history, which has no scrap. */
export type HourRow = { ser: string; hour: number; shots: number; scrap: number | null };

export type ShotTotals = {
  shots: number;
  /** Symphony's scrap classification (meaning pending, see SEMANTICS.scrap). */
  scrap: number;
  /** Shots of the machine-hours whose scrap is known (the base of scrapRate). */
  scrapShots: number;
  /** Σ scrap ÷ Σ shots over the same machine-hours with known scrap (never an average of percentages). */
  scrapRate: number | null;
};

export type DataIssue =
  | { kind: "duplicate"; ser: string; hour: number }
  | { kind: "negative"; ser: string; hour: number }
  | { kind: "scrap_over_shots"; ser: string; hour: number; shots: number; scrap: number }
  | { kind: "above_ceiling"; ser: string; hour: number; shots: number; ceiling: number }
  | { kind: "unknown_machine"; ser: string };

const H = 3_600_000;

/** Clock-hour starts inside [from, to): an hour counts when it starts in the window. */
export function hourStarts(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(from / H) * H; t < to; t += H) out.push(t);
  return out;
}

export function hourlyTotals(
  rows: HourRow[],
  universe: string[],
  from: number,
  to: number,
  opts: {
    timeZone: string;
    window: string;
    now?: number;
    /** Max plausible shots in one hour for one machine (flags counter jumps). */
    ceiling?: number;
  },
): {
  totals: Measured<ShotTotals>;
  perMachine: Map<string, ShotTotals & { hours: number }>;
  issues: DataIssue[];
} {
  const hours = hourStarts(from, to);
  const inWindow = new Set(hours);
  const known = new Set(universe);
  const now = opts.now ?? Date.now();
  const issues: DataIssue[] = [];
  const seen = new Set<string>();
  const perMachine = new Map<string, ShotTotals & { hours: number }>(
    universe.map((ser) => [ser, { shots: 0, scrap: 0, scrapShots: 0, scrapRate: null, hours: 0 }]),
  );
  for (const r of rows) {
    if (!inWindow.has(r.hour)) continue;
    if (!known.has(r.ser)) {
      if (!issues.some((i) => i.kind === "unknown_machine" && i.ser === r.ser))
        issues.push({ kind: "unknown_machine", ser: r.ser });
      continue;
    }
    const key = `${r.ser}@${r.hour}`;
    if (seen.has(key)) {
      issues.push({ kind: "duplicate", ser: r.ser, hour: r.hour });
      continue; // counted once
    }
    seen.add(key);
    if (r.shots < 0 || (r.scrap ?? 0) < 0)
      issues.push({ kind: "negative", ser: r.ser, hour: r.hour });
    else if (r.scrap !== null && r.scrap > r.shots)
      issues.push({
        kind: "scrap_over_shots",
        ser: r.ser,
        hour: r.hour,
        shots: r.shots,
        scrap: r.scrap,
      });
    if (opts.ceiling !== undefined && r.shots > opts.ceiling)
      issues.push({
        kind: "above_ceiling",
        ser: r.ser,
        hour: r.hour,
        shots: r.shots,
        ceiling: opts.ceiling,
      });
    const m = perMachine.get(r.ser)!;
    m.shots += r.shots;
    if (r.scrap !== null) {
      m.scrap += r.scrap;
      m.scrapShots += r.shots;
    }
    m.hours += 1;
  }
  for (const m of perMachine.values()) m.scrapRate = m.scrapShots > 0 ? m.scrap / m.scrapShots : null;

  const shots = [...perMachine.values()].reduce((a, m) => a + m.shots, 0);
  const scrap = [...perMachine.values()].reduce((a, m) => a + m.scrap, 0);
  const scrapShots = [...perMachine.values()].reduce((a, m) => a + m.scrapShots, 0);
  const expected = hours.length * universe.length;
  const captured = [...perMachine.values()].reduce((a, m) => a + m.hours, 0);
  const capture: Capture = {
    expectedMachineHours: expected,
    capturedMachineHours: captured,
    coverage: expected ? captured / expected : 0,
    inProgressHours: hours.filter((h) => h + H > now).length,
    missing: [...perMachine.entries()]
      .map(([ser, m]) => ({ ser, hours: hours.length - m.hours }))
      .filter((m) => m.hours > 0)
      .sort((a, b) => b.hours - a.hours),
  };
  const provenance: Provenance = {
    source: "symphony.live.hourly",
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    timeZone: opts.timeZone,
    window: opts.window,
    machines: universe,
  };
  return {
    totals: {
      value: { shots, scrap, scrapShots, scrapRate: scrapShots > 0 ? scrap / scrapShots : null },
      provenance,
      capture,
      agreement: {
        status: "not_compared",
        reason: "ventana sin día de producción cerrado completo",
      },
      semantics: SEMANTICS.scrap,
    },
    perMachine,
    issues,
  };
}
