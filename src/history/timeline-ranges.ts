/** Windows the Historial screen offers (?rango=…). Plain values: shared by the page and its view. */
export const RANGES = {
  "24h": { hours: 24, label: "24 h" },
  "72h": { hours: 72, label: "3 días" },
  "7d": { hours: 168, label: "7 días" },
} as const;
export type RangeKey = keyof typeof RANGES;
