import { describe, expect, it } from "vitest";
import { classifyExceptions } from "./exceptions";
import { planAll, rateTables, type MoldRate, type PlannerOrder } from "./schedule";

const mold = (dieId: string, cavities: number | null, shotsPerHour: number | null): MoldRate => ({
  dieId,
  partNumbers: ["P-" + dieId],
  cavities,
  shotsPerHour,
  source: "excel",
  note: null,
});
const t = rateTables(
  [mold("M4", 4, 150), mold("NOCAV", null, 60), mold("NOSHOTS", 2, null)],
  [{ dieId: "NOCAV", machine: "DCM 12", cavities: 2, shotsPerHour: 50, source: "manual" }],
);
const TODAY = "2026-11-09";
let nextId = 1;
const order = (p: Partial<PlannerOrder>): PlannerOrder => ({
  id: nextId++,
  partNumber: "P",
  dieId: "M4",
  quantity: 600,
  urgency: "media",
  dueDate: null,
  machine: "DCM 3",
  startOn: TODAY,
  startTime: null,
  seq: 0,
  note: null,
  splitGroup: null,
  shopOrder: null,
  ...p,
});
const run = (orders: PlannerOrder[]) => classifyExceptions(planAll(orders, t, TODAY), orders, t);

describe("classifyExceptions", () => {
  it("is empty (all counts 0, never missing) when every order has a rate and is on time", () => {
    const r = run([order({}), order({ machine: "DCM 4" })]);
    expect(r.rows).toEqual([]);
    expect(r.counts).toEqual({ sinRate: 0, bloqueada: 0, tarde: 0, sinMaquina: 0 });
    expect(r.noDates).toBe(0);
  });

  it("handles no orders at all", () => {
    const r = classifyExceptions(new Map(), [], t);
    expect(r.rows).toEqual([]);
    expect(r.noDates).toBe(0);
  });

  it("tells an order without its own rate from the ones it blocks, with the exact reason", () => {
    const missing = order({ dieId: "NOCAV", seq: 0 });
    const after1 = order({ seq: 1 });
    const after2 = order({ dieId: "NOSHOTS", seq: 2 });
    const r = run([after1, missing, after2]);
    expect(r.counts).toEqual({ sinRate: 2, bloqueada: 1, tarde: 0, sinMaquina: 0 });
    expect(r.noDates).toBe(3);
    const sin = r.rows.filter((x) => x.kind === "sinRate");
    expect(sin.map((x) => [x.order.id, x.problem])).toEqual([
      [missing.id, "El molde NOCAV no tiene cavidades"],
      [after2.id, "El molde NOSHOTS no tiene tiros por hora"],
    ]);
    const blocked = r.rows.find((x) => x.kind === "bloqueada")!;
    expect(blocked.order.id).toBe(after1.id);
    expect(blocked.problem).toMatch(/^Va después de una orden sin rate/);
    // the first order without a rate ahead of it, not the later one
    expect(blocked.blockedBy?.id).toBe(missing.id);
  });

  it("reports a missing mold and an unknown mold, and whether it can be looked up", () => {
    const none = order({ dieId: null });
    const unknown = order({ dieId: "ZZZ", seq: 1, machine: "DCM 4" });
    const r = run([none, unknown]);
    const byId = new Map(r.rows.map((x) => [x.order.id, x]));
    expect(byId.get(none.id)).toMatchObject({
      kind: "sinRate",
      problem: "Falta elegir el molde",
      moldInTable: false,
    });
    expect(byId.get(unknown.id)).toMatchObject({
      kind: "sinRate",
      problem: "El molde ZZZ no está en la tabla de moldes",
      moldInTable: false,
    });
    const cav = run([order({ dieId: "NOCAV" })]).rows[0];
    expect(cav.moldInTable).toBe(true);
  });

  it("a rate measured on the machine wins: not an exception there", () => {
    expect(run([order({ dieId: "NOCAV", machine: "DCM 12" })]).rows).toEqual([]);
  });

  it("marks late orders with their end, and never a blocked or rate-less one", () => {
    // 600 pz at 600 pz/h = 1 h on Monday 9 → due Sunday 8 (the day before): late
    const late = order({ dueDate: "2026-11-08" });
    const onTime = order({ seq: 1, dueDate: "2026-11-09" });
    const r = run([late, onTime]);
    expect(r.counts.tarde).toBe(1);
    const row = r.rows[0];
    expect(row).toMatchObject({ kind: "tarde", problem: null });
    expect(row.order.id).toBe(late.id);
    expect(row.end).toBe(Date.UTC(2026, 10, 9, 1));
    const blocked = run([order({ dieId: "NOCAV" }), order({ seq: 1, dueDate: "2000-01-01" })]);
    expect(blocked.counts.tarde).toBe(0);
  });

  it("lists orders without a machine apart, with their mold's default rate status (info only)", () => {
    const ok = order({ machine: null });
    const noCav = order({ machine: null, dieId: "NOCAV" });
    const noMold = order({ machine: null, dieId: null });
    const r = run([noMold, ok, noCav]);
    expect(r.counts).toEqual({ sinRate: 0, bloqueada: 0, tarde: 0, sinMaquina: 3 });
    // not counted as "sin fecha": that is the planned orders' figure
    expect(r.noDates).toBe(0);
    expect(r.rows.map((x) => x.order.id)).toEqual([noMold.id, ok.id, noCav.id].sort((a, b) => a - b));
    const byId = new Map(r.rows.map((x) => [x.order.id, x]));
    expect(byId.get(ok.id)).toMatchObject({ problem: null, machine: null });
    expect(byId.get(ok.id)!.rate?.piecesPerHour).toBe(600);
    // a machine rate of the mold does not count without a machine
    expect(byId.get(noCav.id)).toMatchObject({
      problem: "El molde NOCAV no tiene cavidades",
      rate: null,
      moldInTable: true,
    });
    expect(byId.get(noMold.id)!.problem).toBe("Falta elegir el molde");
  });

  it("orders rows by category, then machine number (DCM 3 before DCM 12), then queue", () => {
    const a = order({ machine: "DCM 12", dieId: "ZZZ" });
    const b = order({ machine: "DCM 3", dieId: "ZZZ", seq: 1 });
    const c = order({ machine: "DCM 3", dieId: "YYY", seq: 0 });
    const d = order({ machine: null });
    const r = run([a, b, c, d]);
    expect(r.rows.map((x) => [x.kind, x.order.id])).toEqual([
      ["sinRate", c.id],
      ["sinRate", b.id],
      ["sinRate", a.id],
      ["sinMaquina", d.id],
    ]);
  });
});
