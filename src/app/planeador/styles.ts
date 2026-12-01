/**
 * Planner-only class strings on top of the design system (src/ui/kit.tsx): the small row buttons
 * and the urgency colors shared by the order bars, the legend and the "sin máquina" cards.
 */
import type { PlannerOrder } from "@/planner/schedule";

/** Compact secondary button for table rows and inline actions. */
export const btnSmall =
  "inline-flex items-center justify-center gap-1 rounded-control border border-line bg-panel px-1.5 py-0.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40";
/** Same, for removing things (red text, never a red fill). */
export const btnSmallDanger =
  "inline-flex items-center justify-center gap-1 rounded-control border border-hold/30 bg-panel px-1.5 py-0.5 text-xs font-medium text-hold transition-colors duration-150 hover:bg-hold-bg disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Urgency of an order (not its production state): the planner's own urgency tokens (globals.css
 * --color-urgency-*, Argos 2.0): a clear background, dark text and a border of the same dark color,
 * so the orders lead the Gantt. Used by the order bars, the legend and the queue table.
 */
export const URGENCY_TONE: Record<PlannerOrder["urgency"], string> = {
  alta: "border-urgency-high/60 bg-urgency-high-bg text-urgency-high",
  media: "border-urgency-medium/50 bg-urgency-medium-bg text-urgency-medium",
  baja: "border-urgency-low/45 bg-urgency-low-bg text-urgency-low",
};

/** 3 px left edge of an order bar, in its urgency's dark color. */
export const URGENCY_EDGE: Record<PlannerOrder["urgency"], string> = {
  alta: "border-l-urgency-high",
  media: "border-l-urgency-medium",
  baja: "border-l-urgency-low",
};
