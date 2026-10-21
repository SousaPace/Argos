import { STATUS_LABELS, type DisplayStatus } from "@/atlas/status";

const CLS: Record<DisplayStatus, string> = {
  OK: "bg-ok-bg text-ok border-ok",
  HOLD: "bg-hold-bg text-hold border-hold",
  BLOCKED: "bg-hold-bg text-hold border-hold",
  REWORK: "bg-warn-bg text-warn border-warn",
  WAITING: "bg-wait-bg text-wait border-wait",
};

/** Status is never conveyed by color alone: text + border. */
export function StatusBadge({ status }: { status: DisplayStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border-2 px-2 py-0.5 text-xs font-bold ${CLS[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}
