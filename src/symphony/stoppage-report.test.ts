import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { calendarDayNumber, parseStoppageReport } from "./stoppage-report";

const html = readFileSync(path.join(import.meta.dirname, "fixtures/stoppage-report.html"), "utf8");

describe("Symphony stoppage report", () => {
  const report = parseStoppageReport(html);

  it("reads the production day and its 6:00 → 6:00 window", () => {
    expect(report.day).toBe("2026-10-21");
    expect(report.windowStart).toBe("2026-10-21 06:00:00");
  });

  it("reads each machine with its serial and the three shifts, as the page showed them", () => {
    expect(report.machines.map((m) => [m.name, m.ser])).toEqual([
      ["DCM 1", "DCM1"],
      ["DCM 8", "DCM8"],
    ]);
    const [dcm1, dcm8] = report.machines;
    expect(dcm1.shifts).toEqual([
      {
        shift: 1,
        firstShot: "2026-10-21 06:31:04",
        lastShot: "2026-10-21 09:03:00",
        shots: 296,
        stops: 1,
        longestStopS: 15,
        stopTimeS: 15,
      },
      // no shots: "--:--:--"
      {
        shift: 2,
        firstShot: null,
        lastShot: null,
        shots: 0,
        stops: 0,
        longestStopS: 0,
        stopTimeS: 0,
      },
      // crosses midnight: shots before 6:00 belong to the next calendar day
      {
        shift: 3,
        firstShot: "2026-10-21 23:38:50",
        lastShot: "2026-10-22 05:59:42",
        shots: 435,
        stops: 5,
        longestStopS: 2 * 3600 + 15 * 60 + 35,
        stopTimeS: 2 * 3600 + 21 * 60 + 50,
      },
    ]);
    expect(dcm8.shifts.map((s) => s.shots)).toEqual([388, 510, 519]);
    expect(dcm8.shifts[1].firstShot).toBe("2026-10-21 14:30:45");
  });

  it("keeps one copy of a block the page repeats (two machines are named DCM 51)", () => {
    const block = html.slice(html.indexOf("<hr><div"), html.lastIndexOf("<hr>") + 4);
    const doubled = html.replace(block, block + block);
    expect(parseStoppageReport(doubled).machines).toHaveLength(2);
    const altered = html.replace(
      block,
      block + block.replace("Shots Made: 296", "Shots Made: 297"),
    );
    expect(() => parseStoppageReport(altered)).toThrow(/appears twice with different numbers/);
  });

  it("throws on a page that is not a report (layout changed)", () => {
    expect(() => parseStoppageReport("<html>login</html>")).toThrow(/header not found/);
  });

  it("numbers days like the page's calendar (its links: Sept 27 2026 = 9766)", () => {
    expect(calendarDayNumber("2026-09-27")).toBe(9766);
  });
});
