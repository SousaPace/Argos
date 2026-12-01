import {
  CircleAlert,
  Info,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { InsightSeverity, OperationalInsight } from "@/insights/types";
import { EmptyState, Panel } from "@/ui/kit";

/**
 * A short list of operational insights (src/insights): what was observed, its value, the period
 * and the source, most important first. Generic over any screen's insights; the rules that make
 * them live in the pure modules, never here. Everything is visible text (the tooltip only
 * repeats it). Severity is drawn with an icon + a 3px left edge, never color alone; positive /
 * negative mean direction, so they keep the neutral edge and color only the icon and value.
 */
const SEVERITY: Record<
  InsightSeverity,
  { icon: LucideIcon; edge: string; ink: string; label: string }
> = {
  critical: { icon: CircleAlert, edge: "border-l-edge-critical", ink: "text-hold", label: "Crítico" },
  warning: { icon: TriangleAlert, edge: "border-l-edge-warning", ink: "text-warn", label: "Aviso" },
  negative: { icon: TrendingDown, edge: "border-l-silver", ink: "text-hold", label: "Baja" },
  positive: { icon: TrendingUp, edge: "border-l-silver", ink: "text-ok", label: "Sube" },
  info: { icon: Info, edge: "border-l-edge-info", ink: "text-wait", label: "Dato" },
  neutral: { icon: Info, edge: "border-l-silver", ink: "text-ink-3", label: "Contexto" },
};

export function OperationalInsights({
  insights,
  title = "Resumen del periodo",
  subtitle = "lo observado en los datos; no indica causas",
  empty = "Sin hallazgos para este periodo.",
  className,
}: {
  insights: OperationalInsight[];
  title?: string;
  subtitle?: string;
  empty?: string;
  className?: string;
}) {
  return (
    <Panel title={title} subtitle={subtitle} className={className} bodyClassName="px-3 pb-2">
      {insights.length === 0 ? (
        <EmptyState>{empty}</EmptyState>
      ) : (
        // Fits the column at 1366×768; only a very short window scrolls inside the panel.
        <ul className="flex h-full min-h-0 flex-col gap-1.5 relative overflow-y-auto">
          {insights.map((x) => (
            <InsightRow key={x.id} x={x} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function InsightRow({ x }: { x: OperationalInsight }) {
  const s = SEVERITY[x.severity];
  const Icon = s.icon;
  const estimate = x.kind === "estimate";
  // The period stays visible; the source goes in the tooltip and for screen readers.
  const source = x.source ? `fuente: ${x.source}` : "";
  return (
    <li
      title={[x.title, x.value, x.description, x.period, source].filter(Boolean).join(" — ")}
      className={`rounded-r-control border-l-[3px] bg-surface-2/40 py-1 pr-1.5 pl-2 ${s.edge} ${
        // a forecast is never drawn solid, here either
        estimate ? "border-dashed" : ""
      }`}
    >
      <div className="flex items-start gap-1.5">
        <Icon size={14} aria-hidden className={`mt-0.5 shrink-0 ${s.ink}`} />
        <p className="min-w-0 flex-1 text-xs leading-snug font-semibold text-ink">
          <span className="sr-only">{s.label}: </span>
          {x.title}
          {estimate && (
            <span className="ml-1 rounded-badge border border-dashed border-accent/50 px-1 text-[11px] font-medium text-ink-3">
              proyección
            </span>
          )}
        </p>
        {x.value && (
          <span
            className={`tabular shrink-0 text-xs font-semibold whitespace-nowrap ${
              x.severity === "positive" || x.severity === "negative" ? s.ink : "text-ink"
            }`}
          >
            {x.value}
          </span>
        )}
      </div>
      <p className="pl-5 text-[11px] leading-snug text-ink-3">
        {x.description}
        {x.period && <span className="whitespace-nowrap"> · {x.period}</span>}
        {source && <span className="sr-only"> · {source}</span>}
      </p>
    </li>
  );
}
