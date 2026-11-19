import { describe, expect, it } from "vitest";
import { causeHeadline, classifyScrap, type ParamSeries, type RawShot } from "./scrap-cause";

const shot = (sc: number, sT: number, viol: [string, number][] = []): RawShot => ({
  sc,
  sT,
  viol: viol.map(([nm, st]) => ({ nm, st })),
});

describe("classifyScrap", () => {
  it("shots made in Fault with nothing out of limits: scrap por falla", () => {
    const shots = Array.from({ length: 10 }, (_, i) => shot(i, 3));
    const c = classifyScrap("DCM11", shots, []);
    expect(c).toMatchObject({ kind: "falla", scrapShots: 10, faultShots: 10, params: [] });
    expect(causeHeadline(c)).toBe("por falla activa");
  });

  it("names the parameter, the side it broke and its typical value against the limit", () => {
    const shots = [
      shot(1, 2, [["SA_BiscuitLength", 1]]),
      shot(2, 2, [["SA_BiscuitLength", 2]]),
      shot(3, 2, [["SA_BiscuitLength", 2]]),
      shot(4, 1),
    ];
    const series: ParamSeries = {
      id: "SA_BiscuitLength",
      precision: 2,
      limits: { lowAlarm: 0.25, lowWarn: 0.35, highWarn: 1, highAlarm: 1.25 },
      values: new Map([
        [1, 1.17],
        [2, 1.32],
        [3, 1.3],
        [4, 0.8],
      ]),
    };
    const c = classifyScrap("DCM12", shots, [series]);
    expect(c.kind).toBe("proceso");
    expect(c.scrapShots).toBe(3);
    expect(c.params).toEqual([
      expect.objectContaining({
        label: "largo de galleta",
        direction: "alto",
        shots: 3,
        alarm: true,
        value: 1.3,
        warnLimit: 1,
        alarmLimit: 1.25,
      }),
    ]);
    expect(causeHeadline(c)).toBe("largo de galleta alto");
  });

  it("half in Fault, half out of process: mixto; rare violations are left out", () => {
    const shots = [
      ...Array.from({ length: 5 }, (_, i) => shot(i, 3)),
      ...Array.from({ length: 5 }, (_, i) => shot(10 + i, 2, [["SYS_CycleTime", -1]])),
      shot(20, 2, [["SA_VelWin3Average", 1]]),
    ];
    const c = classifyScrap("DCM1", shots, []);
    expect(c.kind).toBe("mixto");
    expect(c.params.map((p) => [p.id, p.direction])).toEqual([["SYS_CycleTime", "bajo"]]);
    expect(causeHeadline(c)).toBe("falla + tiempo de ciclo bajo");
  });

  it("statuses Symphony does not document are counted apart", () => {
    const c = classifyScrap("DCM41", [shot(1, 5), shot(2, 5)], []);
    expect(c.otherShots).toBe(2);
    expect(c.kind).toBe("mixto");
  });
});
