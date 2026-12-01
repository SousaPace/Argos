import { describe, expect, it } from "vitest";
import type { Statistics } from "@/history/statistics";
import {
  COLLECTOR_STALE_MS,
  MAX_INSIGHTS,
  collectorFreshness,
  formatAge,
  formatStamp,
  shiftPace,
  statisticsInsights,
  type CollectorFreshness,
} from "./statistics";

const TZ = "America/Mexico_City";
// 2026-12-01 09:00 in the plant (UTC−6)
const READ_AT = "2026-12-01T15:00:00.000Z";

const fresh: CollectorFreshness = collectorFreshness(
  { lastOk: "2026-12-01T14:59:30.000Z", lastError: null },
  READ_AT,
);
const stale: CollectorFreshness = collectorFreshness(
  { lastOk: "2026-11-30T21:01:00.000Z", lastError: null },
  READ_AT,
);

type Today = NonNullable<Statistics["today"]>;
type Week = NonNullable<Statistics["week"]>;

/** Only the fields the rules read; the rest of Statistics is irrelevant to them. */
function stats(over: Partial<Statistics> = {}): Statistics {
  return {
    range: { from: "2026-09-02", to: "2026-11-30" },
    coverage: {
      first: "2025-01-01",
      last: "2026-11-30",
      daysInRange: 90,
      daysWithData: 90,
      unconfirmedDays: [],
    },
    shifts: [],
    machineDrops: [],
    change28: null,
    today: null,
    week: null,
    ...over,
  } as Statistics;
}

const today = (projected: number, target: number | null, running = 20): Today =>
  ({
    day: "2026-12-01",
    shots: 5000,
    hoursElapsed: 3,
    projected,
    target: target === null ? null : { day: "2026-12-01", target, running, withoutStandard: 0, machines: [] },
  }) as unknown as Today;

const week = (expected: number, target: number | null): Week =>
  ({ monday: "2026-11-30", saturday: "2026-12-05", expected, target }) as unknown as Week;

const change = (name: string, recentAvg: number, baselineAvg: number) => ({
  ser: name.replace(/\D/g, ""),
  name,
  recentAvg,
  baselineAvg,
  change: recentAvg / baselineAvg - 1,
});

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("collectorFreshness", () => {
  it("is fresh within 3 cycles of the server read", () => {
    const at = new Date(Date.parse(READ_AT) - COLLECTOR_STALE_MS).toISOString();
    expect(collectorFreshness({ lastOk: at }, READ_AT).fresh).toBe(true);
  });
  it("is stale one millisecond after 3 cycles", () => {
    const at = new Date(Date.parse(READ_AT) - COLLECTOR_STALE_MS - 1).toISOString();
    expect(collectorFreshness({ lastOk: at }, READ_AT).fresh).toBe(false);
  });
  it("yesterday's success is stale (the reported bug)", () => {
    expect(stale.fresh).toBe(false);
    expect(stale.ageMs).toBe(18 * 3600_000 - 60_000);
  });
  it("a lastOk slightly after the read (skew) counts as fresh", () => {
    expect(collectorFreshness({ lastOk: "2026-12-01T15:00:02Z" }, READ_AT).fresh).toBe(true);
  });
  it("never recorded or no health row → not fresh, no age", () => {
    expect(collectorFreshness({ lastOk: null }, READ_AT)).toMatchObject({ fresh: false, ageMs: null });
    expect(collectorFreshness(undefined, READ_AT)).toMatchObject({ fresh: false, lastOk: null });
  });
  it("accepts Date objects (server props)", () => {
    expect(collectorFreshness({ lastOk: new Date("2026-12-01T14:58:00Z") }, new Date(READ_AT)).fresh).toBe(true);
  });
});

describe("formatStamp / formatAge", () => {
  it("only the time on the same plant day", () => {
    expect(formatStamp(new Date("2026-12-01T14:59:00Z"), READ_AT, TZ)).toBe("08:59");
  });
  it("includes the date when it is another plant day", () => {
    expect(formatStamp(new Date("2026-11-30T21:01:00Z"), READ_AT, TZ)).toBe("30 nov 15:01");
  });
  it("uses the plant calendar, not UTC (UTC already rolled to Dec 1)", () => {
    // 2026-12-01T03:00Z = Nov 30 21:00 in the plant; read at Nov 30 22:00 plant time
    expect(formatStamp(new Date("2026-12-01T03:00:00Z"), "2026-12-01T04:00:00Z", TZ)).toBe("21:00");
  });
  it("ages", () => {
    expect(formatAge(-5000)).toBe("hace 0 min");
    expect(formatAge(5 * 60_000)).toBe("hace 5 min");
    expect(formatAge(18 * 3600_000)).toBe("hace 18 h");
    expect(formatAge(72 * 3600_000)).toBe("hace 3 días");
  });
});

describe("shiftPace", () => {
  it("divides by the report shift lengths 8.5 / 8 / 7.5 h", () => {
    const rows = shiftPace([
      { shift: 1, days: 2, shots: 1700, stops: 0, stopS: 7200 },
      { shift: 2, days: 2, shots: 1600, stops: 0, stopS: 0 },
      { shift: 3, days: 2, shots: 1500, stops: 0, stopS: 0 },
    ]);
    expect(rows.map((r) => r.perHour)).toEqual([100, 100, 100]);
    expect(rows[0]).toMatchObject({ perDay: 850, stopHoursPerDay: 1 });
  });
  it("no days → null, never 0 (no division by zero)", () => {
    expect(shiftPace([{ shift: 2, days: 0, shots: 0, stops: 0, stopS: 0 }])[0]).toEqual({
      shift: 2,
      perDay: null,
      perHour: null,
      stopHoursPerDay: null,
    });
  });
});

describe("statisticsInsights", () => {
  const run = (s: Statistics, c = fresh) => statisticsInsights(s, c, READ_AT, TZ);

  it("nothing to say → empty list", () => {
    expect(run(stats())).toEqual([]);
  });

  it("stale collector: integrity first, with the date, and no target estimates", () => {
    const out = run(stats({ today: today(10_000, 20_000), week: week(50_000, 120_000) }), stale);
    expect(out[0]).toMatchObject({
      id: "integridad-recolector",
      severity: "warning",
      kind: "alert",
      title: "Recolector sin datos desde 30 nov 15:01",
      value: "hace 17 h",
    });
    expect(out[0].description).toContain("no son confiables");
    expect(ids(out)).not.toContain("meta-hoy");
    expect(ids(out)).not.toContain("meta-semana");
  });

  it("collector never recorded", () => {
    const out = run(stats(), collectorFreshness({ lastOk: null }, READ_AT));
    expect(out[0]).toMatchObject({ title: "Recolector sin datos", value: undefined });
  });

  it("collector error is critical", () => {
    const c = { ...fresh, lastError: "timeout" };
    expect(run(stats(), c)[0]).toMatchObject({ severity: "critical", title: "Recolector con error" });
  });

  it("unconfirmed empty days: warning, listed, other missing days counted", () => {
    const out = run(
      stats({
        coverage: {
          first: "2025-01-01",
          last: "2026-11-30",
          daysInRange: 90,
          daysWithData: 86,
          unconfirmedDays: ["2026-11-02", "2026-11-09", "2026-11-16"],
        },
      }),
    );
    expect(out[0]).toMatchObject({
      id: "integridad-cobertura",
      severity: "warning",
      title: "3 días vacíos sin confirmar",
      value: "86 de 90 días",
    });
    expect(out[0].description).toContain("2026-11-02, 2026-11-09 y 2026-11-16");
    expect(out[0].description).toContain("Otro día sin reporte guardado");
  });

  it("other missing days are pluralized", () => {
    const out = run(
      stats({
        coverage: {
          first: "2025-01-01",
          last: "2026-11-30",
          daysInRange: 90,
          daysWithData: 85,
          unconfirmedDays: ["2026-11-02", "2026-11-09", "2026-11-16"],
        },
      }),
    );
    expect(out[0].description).toContain("Otros 2 días sin reporte guardado");
  });

  it("missing days only (history younger than the range): info + where history starts", () => {
    const out = run(
      stats({
        range: { from: "2025-12-02", to: "2026-11-30" },
        coverage: {
          first: "2026-09-01",
          last: "2026-11-30",
          daysInRange: 364,
          daysWithData: 90,
          unconfirmedDays: [],
        },
      }),
    );
    expect(out[0]).toMatchObject({ severity: "info", title: "274 días del periodo sin datos" });
    expect(out[0].description).toContain("El historial empieza el 2026-09-01");
  });

  it("stale collector comes before coverage", () => {
    const out = run(
      stats({
        coverage: { first: null, last: null, daysInRange: 30, daysWithData: 29, unconfirmedDays: [] },
      }),
      stale,
    );
    expect(ids(out)).toEqual(["integridad-recolector", "integridad-cobertura"]);
  });

  it("today and week projections under target are estimates (warning)", () => {
    const out = run(stats({ today: today(15_000, 20_000), week: week(100_000, 120_000) }));
    expect(ids(out)).toEqual(["meta-hoy", "meta-semana"]);
    expect(out[0]).toMatchObject({ kind: "estimate", severity: "warning", value: "75 % de la meta" });
    expect(out[0].title).toContain("Proyección");
    expect(out[1]).toMatchObject({ kind: "estimate", value: "83 % de la meta" });
  });

  it("projection reaching the target is positive, lower priority", () => {
    const out = run(stats({ today: today(21_000, 20_000) }));
    expect(out[0]).toMatchObject({ id: "meta-hoy", severity: "positive", priority: 40 });
  });

  it("no target, target 0, or no today → no target insight (never invented)", () => {
    expect(run(stats({ today: today(15_000, null), week: week(90_000, null) }))).toEqual([]);
    expect(run(stats({ today: today(15_000, 0), week: week(90_000, 0) }))).toEqual([]);
    expect(run(stats({ today: null, week: null }))).toEqual([]);
  });

  it("largest drop and rise by shots per day, with the zero case", () => {
    const out = run(
      stats({
        machineDrops: [
          change("DCM 12", 0, 719),
          change("DCM 28", 258, 935),
          change("DCM 11", 1661, 865),
          change("DCM 47", 2201, 1103),
        ],
      }),
    );
    const drop = out.find((x) => x.id === "maquina-caida")!;
    expect(drop).toMatchObject({
      severity: "negative",
      title: "DCM 12 bajó 719 disparos/día",
      value: "-719/día",
      machineId: "12",
    });
    expect(drop.description).toContain("No disparó en los últimos 7 días");
    expect(drop.description).not.toMatch(/falla/i);
    const rise = out.find((x) => x.id === "maquina-subida")!;
    expect(rise).toMatchObject({ severity: "positive", title: "DCM 47 subió 1,098 disparos/día", value: "+1,098/día" });
  });

  it("ties: first by name, the others mentioned", () => {
    const out = run(stats({ machineDrops: [change("DCM 9", 100, 300), change("DCM 10", 0, 200)] }));
    expect(out[0].title).toBe("DCM 9 bajó 200 disparos/día");
    expect(out[0].description).toContain("Mismo cambio: DCM 10");
  });

  it("no machine changes (all equal or empty) → no machine insight", () => {
    expect(run(stats({ machineDrops: [change("DCM 1", 500, 500)] }))).toEqual([]);
  });

  it("28-day change by direction; 0 or null says nothing", () => {
    expect(run(stats({ change28: -0.051 }))[0]).toMatchObject({
      id: "tendencia-28",
      severity: "negative",
      value: "-5.1 %",
      priority: 30,
    });
    expect(run(stats({ change28: 0.232 }))[0]).toMatchObject({ severity: "positive", value: "+23.2 %" });
    expect(run(stats({ change28: 0 }))).toEqual([]);
    expect(run(stats({ change28: null }))).toEqual([]);
  });

  it("shift pace context, per hour; ties and all-equal", () => {
    const shifts = (a: number, b: number, c: number) => [
      { shift: 1, days: 1, shots: a * 8.5, stops: 0, stopS: 0 },
      { shift: 2, days: 1, shots: b * 8, stops: 0, stopS: 0 },
      { shift: 3, days: 1, shots: c * 7.5, stops: 0, stopS: 0 },
    ];
    const one = run(stats({ shifts: shifts(716, 593, 642) }))[0];
    expect(one).toMatchObject({ id: "turnos-ritmo", severity: "neutral", title: "Turno 1 con el mayor ritmo por hora", value: "716/h" });
    expect(one.description).toContain("593 (T2) y 642 (T3)");
    expect(run(stats({ shifts: shifts(700, 700, 600) }))[0].title).toBe("Turnos 1 y 2 con el mayor ritmo por hora");
    expect(run(stats({ shifts: shifts(600, 600, 600) }))[0].title).toBe("Todos los turnos con el mismo ritmo por hora");
  });

  it("shifts without days are left out of the comparison", () => {
    const out = run(
      stats({
        shifts: [
          { shift: 1, days: 1, shots: 850, stops: 0, stopS: 0 },
          { shift: 2, days: 0, shots: 0, stops: 0, stopS: 0 },
        ],
      }),
    );
    expect(out).toEqual([]);
  });

  it(`caps at ${MAX_INSIGHTS}, priority order, deterministic`, () => {
    const s = stats({
      coverage: { first: null, last: null, daysInRange: 90, daysWithData: 89, unconfirmedDays: ["2026-11-02"] },
      machineDrops: [change("DCM 12", 0, 719), change("DCM 47", 2201, 1103)],
      change28: -0.1,
      shifts: [
        { shift: 1, days: 1, shots: 850, stops: 0, stopS: 0 },
        { shift: 2, days: 1, shots: 400, stops: 0, stopS: 0 },
      ],
    });
    const out = run(s, stale);
    expect(out).toHaveLength(MAX_INSIGHTS);
    expect(ids(out)).toEqual([
      "integridad-recolector",
      "integridad-cobertura",
      "maquina-caida",
      "tendencia-28",
      "maquina-subida",
    ]);
    expect(run(s, stale)).toEqual(out);
  });
});
