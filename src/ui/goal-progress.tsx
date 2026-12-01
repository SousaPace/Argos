/**
 * Progress of a count against a target of the SAME window (docs/DESIGN_SYSTEM.md): a line with the
 * figures and the share of the target, a 6px bar in the real-production color with an optional
 * neutral tick for the time elapsed in the period, then a line with the period, elapsed time and notes. The tick is a time reference, not an "expected by now" target, so it
 * is drawn in ink (not the dashed target color) and always labeled in text. Without a target no bar
 * is drawn (never an empty bar standing in for a missing target). No hooks: server- and client-safe.
 */
import type { ReactNode } from "react";
import { goalProgress, pctLabel } from "@/insights/production";
import { formatQty } from "./format";

export function GoalProgress({
  label,
  period,
  done,
  target,
  unit,
  elapsed,
  detail,
  noTarget,
  title,
}: {
  /** e.g. "Meta del día". */
  label: string;
  /** Window both figures belong to, e.g. "6:00–6:00". */
  period: string;
  done: number;
  /** ≤ 0 or not finite = no target. */
  target: number;
  /** e.g. "disparos". */
  unit: string;
  /** Elapsed share of the period (0–1) and its text; omit when unknown. */
  elapsed?: { fraction: number; label: string };
  /** Notes after the period and elapsed time (basis of the target, previous period). */
  detail?: ReactNode;
  /** Why there is no target, shown after the period when there is none (the bar is not drawn). */
  noTarget: string;
  title?: string;
}) {
  const g = goalProgress(done, target);
  return (
    <div className="min-w-0" title={title}>
      {/* Figures first, the share never truncated: in a narrow card only the unit gives way. */}
      <div className="flex min-w-0 items-baseline gap-1.5 text-xs">
        <span className="shrink-0 font-semibold text-ink">{label}</span>
        <span className="min-w-0 flex-1 truncate text-ink-3">
          <span className="tabular font-semibold text-ink">
            {g.target === null
              ? formatQty(g.done)
              : `${formatQty(g.done)} / ${formatQty(Math.round(g.target))}`}
          </span>{" "}
          {unit}
        </span>
        <span className="shrink-0 text-ink-3">
          {g.target === null ? (
            "sin meta"
          ) : (
            <>
              <span className="tabular font-semibold text-ink">{pctLabel(g.fraction)}</span> de la meta
            </>
          )}
        </span>
      </div>
      {g.target !== null && (
        <div aria-hidden className="relative mt-1 h-1.5 rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-chart-actual" style={{ width: `${g.fill * 100}%` }} />
          {elapsed && (
            <div
              className="absolute -top-[3px] h-3 w-0.5 -translate-x-1/2 rounded-full bg-ink"
              style={{ left: `${Math.min(1, Math.max(0, elapsed.fraction)) * 100}%` }}
            />
          )}
        </div>
      )}
      <div className="mt-0.5 truncate text-[11px] leading-snug text-ink-3">
        {period}
        {g.target === null && ` · ${noTarget}`}
        {elapsed && (
          <>
            {" · "}
            <span className="inline-flex items-center gap-1">
              <span aria-hidden className="inline-block h-2.5 w-0.5 rounded-full bg-ink" />
              {elapsed.label}
            </span>
          </>
        )}
        {detail && <> · {detail}</>}
      </div>
    </div>
  );
}
