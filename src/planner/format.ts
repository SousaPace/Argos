/** How the planner writes dates, hours and rates (Spanish, plant wall clock). Pure: client-safe. */
import { DAY_MS, dayOf, dayStart, isWorkingDay } from "./calendar";
import { SOURCE_LABEL, type Rate } from "./schedule";

// wall-clock ms are Date.UTC of the local fields: format them as UTC
const when = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});
const longDate = new Intl.DateTimeFormat("es-MX", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "lun 9 nov, 14:00" */
export const fmtWhen = (ms: number) => when.format(ms).replace(/\./g, "").replace(" de ", " ");
/** "lun 9 nov" */
export const fmtDay = (day: string) =>
  date.format(dayStart(day)).replace(/\./g, "").replace(" de ", " ");
/** "9 de noviembre de 2026" */
export const fmtLongDay = (day: string) => longDate.format(dayStart(day));

export const fmtInt = (n: number) => Math.round(n).toLocaleString("es-MX");

/** "10.5 h" or "52.0 h (2.2 días)" — machine time at 24 h per working day. */
export function fmtHours(h: number): string {
  const hours = `${h.toLocaleString("es-MX", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} h`;
  return h >= 24
    ? `${hours} (${(h / 24).toLocaleString("es-MX", { maximumFractionDigits: 1 })} días)`
    : hours;
}

/** "600 pz/h · 4 cav × 150 tiros/h · Excel" */
export function fmtRate(r: Rate): string {
  const shots = r.shotsPerHour.toLocaleString("es-MX", { maximumFractionDigits: 1 });
  return `${fmtInt(r.piecesPerHour)} pz/h · ${r.cavities} cav × ${shots} tiros/h · ${SOURCE_LABEL[r.source]}${r.onMachine ? " (en esta máquina)" : ""}`;
}

/** Pieces of [start, end) that fall on working days (Sundays cut out), for drawing. */
export function workingSegments(start: number, end: number): [number, number][] {
  const out: [number, number][] = [];
  for (let t = start; t < end;) {
    const dayEnd = dayStart(dayOf(t)) + DAY_MS;
    const stop = Math.min(end, dayEnd);
    if (isWorkingDay(dayOf(t))) {
      const last = out.at(-1);
      if (last && last[1] === t) last[1] = stop;
      else out.push([t, stop]);
    }
    t = stop;
  }
  return out;
}
