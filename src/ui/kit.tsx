/**
 * ARGOS design system components (docs/DESIGN_SYSTEM.md). Presentational only, no hooks: usable
 * from server and client components. Colors only through the theme tokens (globals.css) or
 * src/ui/tokens.ts; never a loose hex here or in the screens.
 */
import type { LucideIcon } from "lucide-react";
import { CircleAlert, Info, Inbox, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { STATUS } from "./tokens";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ───────────── buttons and controls (class strings: work on <button>, <a> and <Link>) ───────────── */

const control =
  "inline-flex items-center justify-center gap-1.5 rounded-control text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";
/** Orion Navy, white text: the main action of a screen or form. */
export const btnPrimary = cx(control, "bg-brand px-3 py-1.5 text-brand-ink hover:bg-brand-dark");
/** White with a border: every other action. */
export const btnSecondary = cx(
  control,
  "border border-line bg-panel px-3 py-1.5 text-ink hover:bg-hover",
);
/** Square, icon only (give it an aria-label and a title). */
export const btnIcon = cx(control, "h-8 w-8 border border-line bg-panel text-ink hover:bg-hover");
/** Text inputs, selects and textareas. */
export const inputClass =
  "rounded-control border border-line bg-panel px-2 py-1.5 text-sm text-ink placeholder:text-ink-disabled focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25 disabled:bg-surface-2 disabled:text-ink-disabled";
export const labelClass = "flex flex-col gap-1 text-xs font-medium text-ink-3";

/** Segmented control (period pickers, tabs): wrap the items in `segmented`, style each with segItem. */
export const segmented = "inline-flex items-center rounded-control border border-line bg-surface-2 p-0.5";
export function segItem(active: boolean): string {
  return cx(
    "rounded-[5px] px-2.5 py-1 text-xs font-semibold transition-colors duration-150",
    active ? "bg-panel text-ink shadow-card" : "text-ink-3 hover:text-ink",
  );
}

/* ───────────── layout ───────────── */

/** Compact page title row: title + one-line description on the left, controls on the right. */
export function PageHeader({
  title,
  subtitle,
  right,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-center justify-between gap-x-4 gap-y-1", className)}>
      <div className="flex min-w-0 items-baseline gap-3">
        <h1 className="text-lg font-semibold text-ink">{title}</h1>
        {subtitle && <p className="truncate text-xs text-ink-3">{subtitle}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

/** White card with a 1px border and a header row. The base of every panel. */
export function Panel({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  dense,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Tighter header for boards that must fit one screen (the map's side panel). */
  dense?: boolean;
}) {
  return (
    <section
      className={cx(
        "flex min-h-0 flex-col rounded-card border border-line bg-panel shadow-card",
        className,
      )}
    >
      {(title || actions) && (
        <SectionHeader title={title} subtitle={subtitle} actions={actions} dense={dense} />
      )}
      <div className={cx("min-h-0 flex-1", bodyClassName ?? "px-3 pb-3")}>{children}</div>
    </section>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actions,
  dense,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  dense?: boolean;
}) {
  return (
    <header
      className={cx(
        "flex items-start justify-between gap-2 px-3",
        dense ? "pt-1 pb-0.5" : "pt-2.5 pb-1.5",
      )}
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle && <p className="text-xs text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ───────────── KPIs ───────────── */

export type KpiTone = "default" | "critical" | "warning" | "gap" | "projection" | "success";

const kpiTone: Record<KpiTone, { box: string; value: string }> = {
  default: { box: "border-line bg-panel", value: "text-ink" },
  critical: { box: "border-hold/25 bg-hold-bg", value: "text-hold" },
  warning: { box: "border-warn/25 bg-warn-bg", value: "text-warn" },
  success: { box: "border-ok/25 bg-ok-bg", value: "text-ok" },
  // missing data: never a number standing in for it
  gap: { box: "border-dashed border-warn/50 bg-warn-bg", value: "text-warn" },
  // forecasts: dashed blue, so they never read as a measurement
  projection: { box: "border-dashed border-accent/50 bg-panel", value: "text-ink" },
};

/** Label (12px) · value (28px, tabular) · context (11–12px). Same height in a row. */
export function KpiCard({
  label,
  value,
  detail,
  tone = "default",
  icon: Icon,
  title,
  className,
  size = "lg",
}: {
  label: ReactNode;
  value: ReactNode;
  detail?: ReactNode;
  tone?: KpiTone;
  icon?: LucideIcon;
  title?: string;
  className?: string;
  size?: "lg" | "md";
}) {
  const t = kpiTone[tone];
  return (
    <div
      title={title}
      className={cx("flex min-w-0 flex-col rounded-card border px-3 py-2 shadow-card", t.box, className)}
    >
      <div className="flex items-center gap-1 text-xs font-medium text-ink-3">
        {Icon && <Icon size={14} aria-hidden className="shrink-0" />}
        <span className="truncate">{label}</span>
      </div>
      <div
        className={cx(
          "tabular truncate leading-tight font-bold",
          size === "lg" ? "text-[28px]" : "text-xl",
          t.value,
        )}
      >
        {value}
      </div>
      {detail && <div className="line-clamp-2 text-[11px] leading-snug text-ink-3">{detail}</div>}
    </div>
  );
}

/* ───────────── badges, states, alerts ───────────── */

export type Tone = "info" | "success" | "warning" | "critical" | "neutral" | "rework";

const toneClass: Record<Tone, string> = {
  info: "bg-wait-bg text-wait",
  success: "bg-ok-bg text-ok",
  warning: "bg-warn-bg text-warn",
  critical: "bg-hold-bg text-hold",
  neutral: "bg-neutral-bg text-neutral",
  rework: "bg-rework-bg text-rework",
};

export function Badge({
  tone = "neutral",
  children,
  className,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center gap-1 rounded-badge px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        toneClass[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const edgeClass: Record<Tone, string> = {
  info: "border-l-edge-info",
  success: "border-l-ok",
  warning: "border-l-edge-warning",
  critical: "border-l-edge-critical",
  neutral: "border-l-silver",
  rework: "border-l-rework",
};
const toneIcon: Record<Tone, LucideIcon> = {
  info: Info,
  success: Info,
  warning: TriangleAlert,
  critical: CircleAlert,
  neutral: Info,
  rework: Info,
};

/**
 * Banner / operational alert: soft background, 3px colored left edge, icon + text. Never a fully
 * red card. `compact` for list rows (the map's attention panel).
 */
export function Banner({
  tone = "info",
  icon,
  children,
  className,
  compact,
  title,
}: {
  tone?: Tone;
  icon?: LucideIcon | null;
  children: ReactNode;
  className?: string;
  compact?: boolean;
  title?: string;
}) {
  const Icon = icon === null ? null : (icon ?? toneIcon[tone]);
  return (
    <div
      title={title}
      role={tone === "critical" || tone === "warning" ? "alert" : undefined}
      className={cx(
        "flex items-start gap-2 rounded-r-control border-l-[3px]",
        compact ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm",
        toneClass[tone],
        edgeClass[tone],
        className,
      )}
    >
      {Icon && <Icon size={compact ? 14 : 16} aria-hidden className="mt-px shrink-0" />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** Quiet empty state: neutral icon + the original message. Not a "success". */
export function EmptyState({ children, icon: Icon = Inbox }: { children: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex items-center gap-2 px-1 py-2 text-xs text-ink-3">
      <Icon size={14} aria-hidden className="shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/**
 * Freshness of the data: green dot ONLY when `fresh` is true (the reading is recent); otherwise
 * amber "desactualizado". Never claims "en vivo" over stale data.
 */
export function LiveIndicator({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
      <span
        aria-hidden
        className={cx("h-2 w-2 rounded-full", fresh ? "bg-status-running" : "bg-status-process")}
      />
      <span className="sr-only">{fresh ? "Datos al día:" : "Datos desactualizados:"}</span>
      {children}
    </span>
  );
}

/* ───────────── machine states (one legend for every screen) ───────────── */

/** Symphony states in the order every legend uses. Labels as the monitoring screen. */
export const STATUS_LEGEND = [
  { label: "OK", color: STATUS.ok.color },
  { label: "Process", color: STATUS.process.color },
  { label: "Fault", color: STATUS.fault.color },
  { label: "Down", color: STATUS.down.color },
  { label: "Die setup", color: STATUS.dieSetup.color },
  { label: "Offline", color: STATUS.offline.color },
] as const;

/** Small square of a state's color, with the label next to it (never color alone). */
export function StatusSwatch({ color, label }: { color: string; label: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-3">
      <span aria-hidden className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color }} />
      {label}
    </span>
  );
}

/** The shared state legend (map, production, history): same order, colors and words. */
export function StatusLegend({ extra, className }: { extra?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex flex-wrap items-center gap-x-3 gap-y-1", className)}>
      {STATUS_LEGEND.map((s) => (
        <StatusSwatch key={s.label} color={s.color} label={s.label} />
      ))}
      {extra}
    </div>
  );
}

/** Pill with a state's color and readable ink (machine status / mode chips). */
export function StatusBadge({
  color,
  ink,
  children,
  className,
  title,
}: {
  color: string;
  ink: string;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex items-center justify-center rounded-badge px-1.5 text-[11px] leading-[18px] font-semibold",
        className,
      )}
      style={{ background: color, color: ink }}
    >
      {children}
    </span>
  );
}

/* ───────────── tables ───────────── */

/** Dense tables: header on a light gray, 1px row dividers, numbers right-aligned and tabular. */
export const table = {
  table: "w-full border-collapse text-xs",
  thead: "sticky top-0 z-10 bg-surface-2",
  th: "px-2 py-1.5 text-left text-[11px] font-semibold text-ink-3 whitespace-nowrap",
  thNum: "px-2 py-1.5 text-right text-[11px] font-semibold text-ink-3 whitespace-nowrap",
  tr: "border-b border-line last:border-b-0 hover:bg-hover",
  td: "px-2 py-1 text-ink",
  tdNum: "tabular px-2 py-1 text-right text-ink",
  /** Technical identifiers: part numbers, molds, timestamps. */
  mono: "font-mono text-[11.5px]",
} as const;
