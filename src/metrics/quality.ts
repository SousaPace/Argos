/**
 * How much a figure can be trusted, on three SEPARATE axes (a complete capture does not make a
 * figure right, and two sources agreeing does not say what the number means):
 *
 * - capture:   were the data points we expected actually recorded? (per machine-hour)
 * - agreement: does an independent source give the same total? (live hourly vs Stoppage Report)
 * - semantics: is the meaning of the measure confirmed by the plant? (e.g. Symphony's "scrap")
 *
 * Plus the provenance (source, period, window definition, machines) so any figure can be
 * re-computed and audited. Pure: client-safe.
 */

export type Source =
  /** Live feed's 24 h arrays, saved hour by hour by the collector (table machine_hour). */
  | "symphony.live.hourly"
  /** Symphony's Stoppage Report, per its production day 6:00→6:00 and its shifts (report_shift). */
  | "symphony.stoppage_report"
  /** Live feed, read now (the die cast screen's own totals). */
  | "symphony.live.now";

export type Provenance = {
  source: Source;
  /** ISO instants, [from, to). */
  from: string;
  to: string;
  timeZone: string;
  /** What a "day"/period means for this figure, in words (e.g. "horas de reloj", "desde 00:00"). */
  window: string;
  /** Machine serials included (the universe the figure was computed on). */
  machines: string[];
};

export type Capture = {
  expectedMachineHours: number;
  capturedMachineHours: number;
  /** captured / expected, 0–1. */
  coverage: number;
  /** Hours still in progress inside the window (counted as expected, figure not final). */
  inProgressHours: number;
  /** Machines with missing hours, worst first. */
  missing: { ser: string; hours: number }[];
};

export type Agreement =
  | { status: "not_compared"; reason: string }
  | {
      status: "agrees" | "differs";
      against: Source;
      ours: number;
      theirs: number;
      diffPct: number;
    };

export type Semantics = { status: "confirmed" | "pending"; note: string };

export type Measured<T> = {
  value: T;
  provenance: Provenance;
  capture: Capture;
  agreement: Agreement;
  semantics: Semantics;
};

/** Two sources agree when their totals differ by at most this share (0.1 %). */
export const AGREEMENT_TOLERANCE = 0.001;

export type CaptureLevel = "completa" | "parcial" | "insuficiente";

/**
 * Capture level of a figure. Thresholds are a technical default to label figures, not a plant
 * rule: ≥ 99.5 % complete (rounding / last minutes), ≥ 80 % partial, below that insufficient.
 */
export function captureLevel(c: Capture): CaptureLevel {
  if (c.coverage >= 0.995) return "completa";
  if (c.coverage >= 0.8) return "parcial";
  return "insuficiente";
}

export function compareSources(
  ours: number,
  theirs: number,
  against: Source,
  tolerance = AGREEMENT_TOLERANCE,
): Agreement {
  const base = Math.max(Math.abs(theirs), 1);
  const diffPct = (ours - theirs) / base;
  return {
    status: Math.abs(diffPct) <= tolerance ? "agrees" : "differs",
    against,
    ours,
    theirs,
    diffPct,
  };
}

/** Symphony's measures and whether their meaning is confirmed by the plant (2026-10-29). */
export const SEMANTICS = {
  shots: {
    status: "confirmed",
    note: "Disparos de la máquina según Symphony (hSh). Coinciden con el Stoppage Report (±0.03 %).",
  },
  scrap: {
    status: "pending",
    note: "Clasificación «scrap» de Symphony (hSch). No equivale a «fuera de límite» ni «con falla»; falta confirmar con Calidad si son piezas rechazadas. No convertir a piezas ni dinero.",
  },
} as const satisfies Record<string, Semantics>;
