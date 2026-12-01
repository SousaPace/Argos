/**
 * ARGOS design tokens for places that need a literal color instead of a CSS class: SVG fills on the
 * plant map and charts, and the Excel exports. SAME VALUES as the @theme block in
 * src/app/globals.css (the source for everything styled with Tailwind classes): change both
 * together. See docs/DESIGN_SYSTEM.md. Pure: client- and server-safe.
 */
export const BRAND = {
  primary: "#182F49", // Orion Navy: navigation, primary actions
  accent: "#3279B8", // Argos Blue: interaction, selection
  black: "#121212",
  dark: "#101E30", // Deep Navy: dark surfaces
  silver: "#A4ADB8",
  white: "#FFFFFF",
} as const;

export const UI = {
  background: "#F1F4F8",
  surface: "#FFFFFF",
  surface2: "#E9EEF4",
  border: "#DCE2E9",
  text: "#17212B",
  textSecondary: "#64748B",
  textDisabled: "#94A3B8",
  selected: "#E3EDF8",
  hover: "#EDF2F7",
  mapBackdrop: "#232B33",
} as const;

/**
 * Symphony machine states. Same meaning and codes as the monitoring screen; only the tones are
 * Argos's (2026-11-30 redesign). `ink` = text drawn on top of the color.
 */
export const STATUS = {
  ok: { color: "#2563EB", ink: "#FFFFFF" },
  process: { color: "#EAB308", ink: "#17212B" },
  fault: { color: "#DC2626", ink: "#FFFFFF" },
  down: { color: "#EA580C", ink: "#FFFFFF" },
  dieSetup: { color: "#9333EA", ink: "#FFFFFF" },
  offline: { color: "#334155", ink: "#FFFFFF" },
  running: { color: "#16A34A", ink: "#FFFFFF" },
  noData: { color: "#CBD5E1", ink: "#17212B" },
} as const;

/** Soft semantic backgrounds + text, for alerts, banners and badges. */
export const TONE = {
  info: { bg: "#EFF6FF", fg: "#1D4ED8", edge: "#3279B8" },
  success: { bg: "#F0FDF4", fg: "#15803D", edge: "#16A34A" },
  warning: { bg: "#FFFBEB", fg: "#92400E", edge: "#EAB308" },
  critical: { bg: "#FEF2F2", fg: "#B91C1C", edge: "#DC2626" },
  neutral: { bg: "#F1F5F9", fg: "#475569", edge: "#94A3B8" },
  rework: { bg: "#F5F3FF", fg: "#7E22CE", edge: "#9333EA" },
} as const;

/** One color per concept in every chart, so a metric never changes color between screens. */
export const CHART = {
  actual: "#3279B8", // real production, good shots
  expected: "#93B8E0",
  target: "#182F49",
  scrap: "#DC2626",
  positive: "#16A34A",
  negative: "#DC2626",
  historical: "#94A3B8",
  grid: "#DCE2E9",
  axis: "#64748B",
  ink: "#17212B",
  projection: "#DBEAFE", // forecast ranges
  average: "#182F49", // moving averages
  below: "#94A3B8", // per-machine performance under 100 % of the standard (not red: not critical)
  goal: "#475569", // target marks, dashed, so they never read as the moving average
} as const;

/** Urgency of a planner order (bar background + text/border). Mirrors --color-urgency-*. */
export const URGENCY = {
  alta: { bg: "#FEE2E2", fg: "#B91C1C" },
  media: { bg: "#FEF3C7", fg: "#92400E" },
  baja: { bg: "#DBEAFE", fg: "#1D4ED8" },
} as const;

/**
 * The plant drawn as an engineering blueprint (login screen): generated into
 * public/brand/plant-blueprint.svg by scripts/make-login-blueprint.mts from the official plan.
 */
export const BLUEPRINT = {
  outline: "#7DA5CC",
  secondary: "#41688C",
  surface: "#203D58",
  accent: "#60A5FA",
  muted: "#5B83AA",
} as const;
