import { describe, expect, it } from "vitest";
import { addWorkingHours, dayStart, weekOf } from "./calendar";
import { machineFromOperation, parseErpSchedule, planImport } from "./erp-schedule";
import { moldsFromSheet } from "./excel";
import { workingSegments } from "./format";
import { buildRuns } from "./runs";
import {
  estimateAtEnd,
  moldsForPart,
  planMachine,
  rateFor,
  rateTables,
  recommend,
  recommendSplit,
  type MoldRate,
  type PlannerOrder,
} from "./schedule";

const at = (day: string, h = 0) => dayStart(day) + h * 3_600_000;
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().slice(0, 16));

const mold = (dieId: string, cavities: number | null, shotsPerHour: number | null): MoldRate => ({
  dieId,
  partNumbers: ["P-" + dieId],
  cavities,
  shotsPerHour,
  source: "excel",
  note: null,
});
const t = rateTables(
  [mold("M4", 4, 150), mold("M1", 1, 60), mold("NOCAV", null, 60)],
  [{ dieId: "M4", machine: "DCM 12", cavities: 4, shotsPerHour: 55.5, source: "symphony" }],
);
let nextId = 1;
const order = (p: Partial<PlannerOrder>): PlannerOrder => ({
  id: nextId++,
  partNumber: "P",
  dieId: "M4",
  quantity: 600,
  urgency: "media",
  dueDate: null,
  machine: "DCM 17",
  startOn: "2026-11-09",
  startTime: null,
  seq: 0,
  note: null,
  splitGroup: null,
  shopOrder: null,
  ...p,
});

describe("calendar", () => {
  it("weeks start on Monday", () => {
    expect(weekOf("2026-11-09")).toBe("2026-11-09");
    expect(weekOf("2026-11-15")).toBe("2026-11-09"); // Sunday belongs to the week before
  });
  it("skips Sunday", () => {
    // Saturday 20:00 + 10 h = 4 h Saturday + Sunday off + 6 h Monday
    expect(iso(addWorkingHours(at("2026-11-14", 20), 10))).toBe("2026-11-16T06:00");
  });
});

describe("rateFor", () => {
  it("pieces/h = shots/h × cavities", () =>
    expect(rateFor("M4", "DCM 17", t)).toMatchObject({ piecesPerHour: 600, onMachine: false }));
  it("a figure measured on the machine wins", () =>
    expect(rateFor("M4", "DCM 12", t)).toMatchObject({ piecesPerHour: 222, onMachine: true }));
  it("says why there is no rate", () => {
    expect(rateFor(null, "DCM 17", t)).toEqual({ missing: "Falta elegir el molde" });
    expect(rateFor("NOCAV", "DCM 17", t)).toEqual({ missing: "El molde NOCAV no tiene cavidades" });
    expect(rateFor("ZZZ", "DCM 17", t)).toHaveProperty("missing");
  });
});

describe("planMachine", () => {
  it("runs orders back to back from their start day", () => {
    const [a, b] = planMachine(
      "DCM 17",
      [order({ quantity: 6000, seq: 0 }), order({ quantity: 1200, seq: 1, dueDate: "2026-11-09" })],
      t,
      "2026-11-09",
    );
    expect([iso(a.start), iso(a.end), a.hours]).toEqual([
      "2026-11-09T00:00",
      "2026-11-09T10:00",
      10,
    ]);
    expect([iso(b.start), iso(b.end), b.late]).toEqual([
      "2026-11-09T10:00",
      "2026-11-09T12:00",
      false,
    ]);
  });
  it("never starts before its day and marks late orders", () => {
    const [, b] = planMachine(
      "DCM 17",
      [
        order({ quantity: 600 }),
        order({ startOn: "2026-11-11", quantity: 60000, dueDate: "2026-11-12" }),
      ],
      t,
      "2026-11-09",
    );
    expect(iso(b.start)).toBe("2026-11-11T00:00");
    expect(b.late).toBe(true); // 100 h from Wednesday ends on Sunday's next Monday
  });
  it("an order without a rate blocks the ones after it", () => {
    const [a, b] = planMachine(
      "DCM 17",
      [order({ dieId: "NOCAV", seq: 0 }), order({ seq: 1 })],
      t,
      "2026-11-09",
    );
    expect(a.problem).toMatch(/cavidades/);
    expect([b.start, b.hours]).toEqual([null, 1]);
    expect(b.problem).toMatch(/sin rate/);
  });
});

describe("start time", () => {
  it("an order starts at its hour of its day", () => {
    const [a, b] = planMachine(
      "DCM 17",
      [order({ startTime: "07:00", quantity: 600 }), order({ startTime: "06:00", quantity: 600 })],
      t,
      "2026-11-09",
    );
    // 06:00 runs first (earlier start), 07:00 waits for the 06:00 one to end at 07:00
    expect([iso(a.start), iso(a.end)]).toEqual(["2026-11-09T06:00", "2026-11-09T07:00"]);
    expect([iso(b.start), iso(b.end)]).toEqual(["2026-11-09T07:00", "2026-11-09T08:00"]);
  });
});

describe("estimateAtEnd", () => {
  it("puts the draft after everything the machine already has", () => {
    const queue = [order({ quantity: 6000, startOn: "2026-11-10" })];
    const e = estimateAtEnd(
      {
        partNumber: "P",
        dieId: "M1",
        quantity: 120,
        urgency: "alta",
        dueDate: null,
        startOn: "2026-11-09",
        startTime: null,
        note: null,
      },
      "DCM 17",
      queue,
      t,
      "2026-11-09",
    );
    expect([iso(e.start), iso(e.end)]).toEqual(["2026-11-10T10:00", "2026-11-10T12:00"]);
  });
});

describe("recommend", () => {
  it("most urgent first, then earliest due date, all from today", () => {
    const orders = [
      order({ id: 101, urgency: "baja", seq: 0 }),
      order({ id: 102, urgency: "alta", seq: 1, dueDate: "2026-11-20" }),
      order({ id: 103, urgency: "alta", seq: 2, dueDate: "2026-11-12" }),
      order({ id: 104, machine: null }),
    ];
    expect(recommend(orders, t, "2026-11-10", "09:00")).toEqual([
      { id: 103, machine: "DCM 17", startOn: "2026-11-10", startTime: "09:00", seq: 0 },
      { id: 102, machine: "DCM 17", startOn: "2026-11-10", startTime: "09:00", seq: 1 },
      { id: 101, machine: "DCM 17", startOn: "2026-11-10", startTime: "09:00", seq: 2 },
    ]);
  });
});

describe("moldsForPart", () => {
  const molds = [
    { ...mold("A", 4, 1), partNumbers: ["C1832515300XXP"] },
    { ...mold("B", 4, 1), partNumbers: ["C183251530012P"] },
    { ...mold("C", 4, 1), partNumbers: ["DR-332"] },
  ];
  it("exact first, then X-wildcard families", () =>
    expect(moldsForPart("C183251530012P", molds).map((m) => [m.mold.dieId, m.by])).toEqual([
      ["B", "exact"],
      ["A", "wildcard"],
    ]));
  it("ignores dashes and case", () =>
    expect(moldsForPart("dr332", molds).map((m) => m.mold.dieId)).toEqual(["C"]));
});

describe("moldsFromSheet", () => {
  const header = [
    "NUM. DE MOLDE",
    "NUM. DE PARTE",
    "Numero de cavidades",
    "Disparo",
    "Tiros por hora std B&L",
  ];
  it("one mold per die, and leaves disagreeing figures empty with a note", () => {
    const molds = moldsFromSheet([
      header,
      ["2200-220-00", "C1", 4, 6, 111],
      ["2200-220-00", "C2 / C5", 4, 6, 111],
      ["2200-185-00", "C3", 1, 6, 50],
      ["2200-185-00", "C3", 4, 6, 50],
      ["2215-115-00", "C4", 2, 6, 0],
      ["", "ignored", 1, 1, 1],
    ]);
    expect(molds).toEqual([
      {
        dieId: "2200-185-00",
        partNumbers: ["C3"],
        cavities: null,
        shotsPerHour: 50,
        source: "excel",
        note: "Excel con valores distintos de cavidades: 1, 4",
      },
      {
        dieId: "2200-220-00",
        partNumbers: ["C1", "C2", "C5"],
        cavities: 4,
        shotsPerHour: 111,
        source: "excel",
        note: null,
      },
      {
        dieId: "2215-115-00",
        partNumbers: ["C4"],
        cavities: 2,
        shotsPerHour: null,
        source: "excel",
        note: "Excel con tiros por hora = 0",
      },
    ]);
  });
});

describe("recommendSplit", () => {
  const free = at("2026-11-09");
  it("the plant's example: more pieces to the faster machine, all end together", () =>
    expect(
      recommendSplit(100_000, [
        { machine: "DCM 1", piecesPerHour: 150, freeAt: free },
        { machine: "DCM 3", piecesPerHour: 50, freeAt: free },
        { machine: "DCM 4", piecesPerHour: 50, freeAt: free },
      ]),
    ).toEqual([
      { machine: "DCM 1", quantity: 60_000 },
      { machine: "DCM 3", quantity: 20_000 },
      { machine: "DCM 4", quantity: 20_000 },
    ]));
  it("a machine busy for a while gets less; one busy past the end gets nothing", () => {
    const split = recommendSplit(1_000, [
      { machine: "A", piecesPerHour: 100, freeAt: free },
      { machine: "B", piecesPerHour: 100, freeAt: free + 2 * 3_600_000 },
      { machine: "C", piecesPerHour: 100, freeAt: free + 100 * 3_600_000 },
    ]);
    // A runs T h, B runs T − 2 h: 100T + 100(T − 2) = 1000 → T = 6
    expect(split).toEqual([
      { machine: "A", quantity: 600 },
      { machine: "B", quantity: 400 },
      { machine: "C", quantity: 0 },
    ]);
  });
  it("keeps the exact total and skips machines without a rate", () => {
    const split = recommendSplit(100, [
      { machine: "A", piecesPerHour: 30, freeAt: free },
      { machine: "B", piecesPerHour: 30, freeAt: free },
      { machine: "C", piecesPerHour: 30, freeAt: free },
      { machine: "D", piecesPerHour: null, freeAt: free },
    ]);
    expect(split.reduce((s, x) => s + x.quantity, 0)).toBe(100);
    expect(split.find((x) => x.machine === "D")!.quantity).toBe(0);
  });
});

describe("ERP molding schedule", () => {
  const rows = [
    ["Molding Schedule report  Printed: 11/6/2026"],
    [
      "Operation",
      "Order Item",
      "StartDate",
      "Time",
      "Product",
      "Description",
      "Tool",
      "Config",
      "Customer",
      "Mtype",
      "Cavity",
      "Sched Qty",
      "Qty to Make",
      "Mach Hrs Remain",
      "Shifts",
      "Family",
    ],
    [
      "42H0601",
      "4243958-1",
      new Date(Date.UTC(2026, 10, 5)),
      "0600",
      "C187343610001P",
      "ENDSHIELD",
      "2200-183-00",
      "",
      "",
      "A383",
      4,
      8000,
      8000,
      30.25,
      3,
      0,
    ],
    [
      "42H1237",
      "4243001-1",
      "2026-07-24",
      "0600",
      "HS-1232",
      "X",
      "2215-401-00",
      "",
      "",
      "A383",
      1,
      500,
      0,
      0,
      0,
      0,
    ],
    [
      "42CN117",
      "4243950-1",
      "2026-09-28",
      "0600",
      "S333",
      "Y",
      "",
      "",
      "",
      "A383",
      1,
      10194,
      5108,
      54.9,
      5,
      0,
    ],
    [
      "42H0699",
      "4249999-1",
      "2026-11-01",
      "0600",
      "P",
      "Z",
      "M",
      "",
      "",
      "A383",
      1,
      10,
      10,
      1,
      0,
      0,
    ],
    [
      "42H0611",
      "4243900-1",
      "11/2/2026",
      "0600",
      "C1",
      "W",
      "2200-220-00",
      "",
      "",
      "A383",
      4,
      100,
      60,
      1,
      0,
      0,
    ],
  ];
  it("maps 42H + tonnage + number to the DCM", () => {
    expect(machineFromOperation("42H0643")).toBe("DCM 43");
    expect(machineFromOperation("42H1237")).toBe("DCM 37");
    expect(machineFromOperation("42CN117")).toBeNull();
  });
  it("adds new die cast orders, keeps known shop orders, skips the rest", () => {
    const parsed = parseErpSchedule(rows);
    expect(parsed[0]).toMatchObject({
      machine: "DCM 1",
      dieId: "2200-183-00",
      cavities: 4,
      toMake: 8000,
      startDate: "2026-11-05",
    });
    expect(parsed[4].startDate).toBe("2026-11-02");
    const plan = planImport(parsed, new Set(["4243900-1"]));
    expect(plan.add.map((r) => r.shopOrder)).toEqual(["4243958-1"]);
    expect(plan.existing.map((r) => r.shopOrder)).toEqual(["4243900-1"]);
    expect(plan.skipped.map((s) => s.why)).toEqual([
      "Ya no faltan piezas",
      "No es operación de die cast",
      "Máquina 42H0699 no está en la lista de DCM",
    ]);
  });
  it("refuses a sheet that is not the report", () =>
    expect(() => parseErpSchedule([["a", "b"]])).toThrow(/Molding Schedule/));
});

describe("workingSegments", () => {
  it("cuts Sunday out of a run", () =>
    expect(
      workingSegments(at("2026-11-14", 20), at("2026-11-16", 6)).map(([a, b]) => [iso(a), iso(b)]),
    ).toEqual([
      ["2026-11-14T20:00", "2026-11-15T00:00"],
      ["2026-11-16T00:00", "2026-11-16T06:00"],
    ]));
});

describe("buildRuns (what ran)", () => {
  const H = 3_600_000;
  const t0 = at("2026-11-02", 6);
  const hours = [
    { machine: "DCM 17", hour: t0, shots: 100, scrap: 5 },
    { machine: "DCM 17", hour: t0 + H, shots: 120, scrap: 3 },
    { machine: "DCM 17", hour: t0 + 2 * H, shots: 0, scrap: 0 }, // stopped: ignored
    { machine: "DCM 17", hour: t0 + 3 * H, shots: 80, scrap: null }, // die changed
    { machine: "DCM 17", hour: t0 + 30 * H, shots: 50, scrap: 1 }, // same die after a long stop
  ];
  const intervals = [
    { machine: "DCM 17", since: t0, until: t0 + 2.5 * H, dieId: "M4", part: "P4" },
    { machine: "DCM 17", since: t0 + 2.6 * H, until: t0 + 40 * H, dieId: "NEW", part: "PN" },
  ];
  const cav = (die: string) => (die === "M4" ? 4 : null);
  const runs = buildRuns(hours, intervals, cav, t0 + 31 * H - 1);
  it("one run per die, split by long stops; pieces only with known cavities", () => {
    expect(runs.map((r) => [r.dieId, r.shots, r.pieces, r.scrap, r.status])).toEqual([
      ["M4", 220, 880, 8, "completado"],
      ["NEW", 80, null, null, "completado"],
      ["NEW", 50, null, 1, "en curso"],
    ]);
  });
  it("no die record → unknown die, not a guess", () => {
    const [r] = buildRuns(
      [{ machine: "DCM 1", hour: t0, shots: 10, scrap: 0 }],
      [],
      cav,
      t0 + 9 * H,
    );
    expect([r.dieId, r.pieces, r.status]).toEqual([null, null, "completado"]);
  });
});
