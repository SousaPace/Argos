import { describe, expect, it } from "vitest";
import type { PartRoute } from "@/atlas/part-route";
import { missingFields, type Rack, type WarehouseBox } from "./racks";
import { shopOrderFrom, validateBox, type BoxInput } from "./validate";

const racks: Rack[] = [{ name: "A/B", sides: ["A", "B"], box: { x0: 0, y0: 0, x1: 1, y1: 1 } }];
const route = {
  partNumber: "P1",
  description: null,
  version: 1,
  steps: [
    { sequence: 1, processCode: "42CM000" },
    { sequence: 2, processCode: "42SF000" },
  ],
} as PartRoute;
const ok: BoxInput = {
  kind: "FG",
  partNumber: " P1 ",
  wipStep: "",
  rack: "A/B",
  side: "B",
  position: "12",
  pieces: "24",
  addedOn: "2026-11-03",
  shopOrder: "1234",
  shopOrderDate: "2026-11-01",
  copies: 1,
};
const ctx = { racks, route, today: "2026-11-04", occupied: 0 };
const errorsOf = (r: ReturnType<typeof validateBox>) => ("errors" in r ? r.errors : []);

describe("validateBox", () => {
  it("accepts a complete FG box", () => {
    expect(validateBox(ok, ctx)).toEqual({
      value: {
        kind: "FG",
        partNumber: "P1",
        wipStepCode: null,
        wipStepSeq: null,
        rack: "A/B",
        side: "B",
        position: 12,
        pieces: 24,
        addedOn: "2026-11-03",
        shopOrder: "4241234/1",
        shopOrderDate: "2026-11-01",
        copies: 1,
      },
    });
  });

  it("a WIP box keeps the route step it stopped at", () => {
    expect(validateBox({ ...ok, kind: "WIP", wipStep: "2" }, ctx)).toMatchObject({
      value: { wipStepCode: "42SF000", wipStepSeq: 2 },
    });
    expect(errorsOf(validateBox({ ...ok, kind: "WIP", wipStep: "9" }, ctx))).toEqual([
      "Ese paso no está en la ruta de la pieza.",
    ]);
  });

  it("without an Atlas route the step is typed by hand", () => {
    const r = validateBox(
      { ...ok, kind: "WIP", wipStep: " pintura " },
      { ...ctx, route: undefined },
    );
    expect(r).toMatchObject({ value: { wipStepCode: "pintura", wipStepSeq: null } });
  });

  it("only kind, rack and side are required: unknown data is saved empty", () => {
    const r = validateBox(
      {
        ...ok,
        kind: "WIP",
        partNumber: "",
        position: "",
        pieces: "",
        addedOn: "",
        shopOrder: " ",
        shopOrderDate: "",
      },
      ctx,
    );
    expect(r).toMatchObject({
      value: {
        partNumber: null,
        wipStepCode: null,
        position: null,
        pieces: null,
        addedOn: null,
        shopOrder: null,
        shopOrderDate: null,
      },
    });
    expect(errorsOf(validateBox({ ...ok, kind: "", rack: "" }, ctx))).toEqual([
      "Elige si es WIP o FG.",
      "Elige el rack o el área.",
    ]);
  });

  it("what is typed must be valid", () => {
    expect(
      errorsOf(
        validateBox({ ...ok, side: "C", position: "31", addedOn: "2026-12-01", copies: 0 }, ctx),
      ),
    ).toEqual([
      "Elige el lado del rack A/B.",
      "La posición va de 1 a 30.",
      "La fecha en que se añadió no puede ser futura.",
      "Cajas iguales: de 1 a 100.",
    ]);
    expect(
      errorsOf(validateBox({ ...ok, shopOrderDate: "2026-11-04", addedOn: "2026-11-02" }, ctx)),
    ).toEqual(["La shop order no puede ser posterior a la fecha en que se añadió la caja."]);
  });

  it("a position holds at most 6 boxes (not checked when the position is unknown)", () => {
    expect(validateBox({ ...ok, copies: 2 }, { ...ctx, occupied: 4 })).toHaveProperty("value");
    expect(errorsOf(validateBox({ ...ok, copies: 3 }, { ...ctx, occupied: 4 }))).toEqual([
      "En B12 caben 6 cajas: ya hay 4, solo caben 2 más.",
    ]);
    expect(errorsOf(validateBox(ok, { ...ctx, occupied: 6 }))).toEqual([
      "En B12 caben 6 cajas: ya hay 6, está llena.",
    ]);
    expect(validateBox({ ...ok, position: "" }, { ...ctx, occupied: 6 })).toHaveProperty("value");
  });
});

describe("missingFields", () => {
  const full: WarehouseBox = {
    id: 1,
    kind: "WIP",
    partNumber: "P1",
    wipStepCode: "42SF000",
    wipStepSeq: 2,
    rack: "A/B",
    side: "A",
    position: 3,
    pieces: 24,
    addedOn: "2026-11-03",
    shopOrder: "SO",
    shopOrderDate: "2026-11-01",
  };

  it("a box with every field is complete", () => {
    expect(missingFields(full)).toEqual([]);
  });

  it("lists what is missing; the step only counts for WIP", () => {
    expect(missingFields({ ...full, wipStepCode: null, pieces: null })).toEqual([
      "paso de WIP",
      "piezas por caja",
    ]);
    expect(missingFields({ ...full, kind: "FG", wipStepCode: null })).toEqual([]);
  });

  it("the shop order and its date are optional for now (2026-11-11)", () => {
    expect(missingFields({ ...full, shopOrder: null, shopOrderDate: null })).toEqual([]);
  });

  it("pieces per box must be a whole number above 0", () => {
    expect(validateBox({ ...ok, pieces: " 48 " }, ctx)).toMatchObject({ value: { pieces: 48 } });
    for (const bad of ["0", "-3", "2.5", "abc"])
      expect(errorsOf(validateBox({ ...ok, pieces: bad }, ctx))).toEqual([
        "Piezas por caja: un número entero mayor que 0.",
      ]);
  });
});

describe("shop order 424####/1", () => {
  it("only the 4 digits are typed; the full number is saved", () => {
    expect(validateBox({ ...ok, shopOrder: "0057" }, ctx)).toMatchObject({
      value: { shopOrder: "4240057/1" },
    });
    // a full number pasted in is accepted too
    expect(shopOrderFrom(" 4249876/1 ")).toBe("4249876/1");
    expect(shopOrderFrom("")).toBeNull();
  });

  it("anything else is rejected", () => {
    for (const bad of ["123", "12345", "abcd", "4251234/1", "4241234/2"])
      expect(errorsOf(validateBox({ ...ok, shopOrder: bad }, ctx))).toEqual([
        "La shop order lleva 4 dígitos: 424____/1.",
      ]);
  });
});
