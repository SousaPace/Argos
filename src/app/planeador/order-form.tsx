"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { fmtDay, fmtHours, fmtInt, fmtRate, fmtWhen } from "@/planner/format";
import {
  URGENCIES,
  URGENCY_LABEL,
  estimateAtEnd,
  moldsForPart,
  partMatches,
  rateFor,
  recommendSplit,
  type MoldRate,
  type Planned,
  type PlannerOrder,
  type RateTables,
} from "@/planner/schedule";
import { validateOrder, type OrderInput } from "@/planner/validate";
import { btnPrimary, inputClass, labelClass } from "@/ui/kit";
import { Plus, X } from "lucide-react";

export type Part = { partNumber: string; description: string | null };

const blank = (today: string): OrderInput => ({
  partNumber: "",
  dieId: "",
  quantity: "",
  urgency: "media",
  dueDate: "",
  machine: "",
  startOn: today,
  startTime: "",
  note: "",
});

/** Add or correct an order; shows the rate and when it would end while it is typed. */
export function OrderForm({
  machines,
  molds,
  tables,
  plans,
  parts,
  today,
  editing,
  onStopEdit,
  onPreview,
}: {
  machines: string[];
  molds: MoldRate[];
  tables: RateTables;
  plans: Map<string, Planned[]>;
  parts: Part[];
  today: string;
  editing: PlannerOrder | null;
  onStopEdit: () => void;
  /** Where the order being typed would run (not saved yet), to draw it on the week. */
  onPreview: (preview: Planned[]) => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<OrderInput>(blank(today));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  // split among several machines (not while editing one order)
  const [splitting, setSplitting] = useState(false);
  const [splitMachines, setSplitMachines] = useState<string[]>([]);
  // pieces typed by hand per machine; the rest follow the recommendation
  const [splitTyped, setSplitTyped] = useState<Record<string, string>>({});
  const set = (patch: Partial<OrderInput>) => setForm((f) => ({ ...f, ...patch }));

  // a new order to edit was picked on the board: load it (state adjusted during render)
  if (editing && editing.id !== editingId) {
    setEditingId(editing.id);
    setErrors([]);
    setMessage("");
    setForm({
      partNumber: editing.partNumber,
      dieId: editing.dieId ?? "",
      quantity: String(editing.quantity),
      urgency: editing.urgency,
      dueDate: editing.dueDate ?? "",
      machine: editing.machine ?? "",
      startOn: editing.startOn ?? today,
      startTime: editing.startTime ?? "",
      note: editing.note ?? "",
    });
  }
  const stop = () => {
    setEditingId(null);
    setErrors([]);
    setForm(blank(today));
    onStopEdit();
  };

  const partList = useMemo(() => {
    const fromMolds = molds.flatMap((m) => m.partNumbers).filter((p) => !/XX/i.test(p));
    const known = new Map(parts.map((p) => [p.partNumber, p.description]));
    for (const p of fromMolds) if (!known.has(p)) known.set(p, null);
    return [...known].sort((a, b) => a[0].localeCompare(b[0]));
  }, [molds, parts]);
  const candidates = moldsForPart(form.partNumber, molds);
  const chosen = molds.find((m) => m.dieId === form.dieId.trim());
  const quantity = Number(form.quantity);
  const validQty = Number.isInteger(quantity) && quantity > 0;
  const dieId = form.dieId.trim() || null;
  const rate = rateFor(dieId, form.machine || null, tables);

  // when it would end at the end of the chosen machine's queue (the order itself left out)
  const queueOf = (m: string) =>
    (plans.get(m) ?? []).map((p) => p.order).filter((o) => o.id !== editingId);
  const draft = {
    partNumber: form.partNumber,
    dieId,
    quantity: validQty ? quantity : 0,
    urgency: form.urgency as PlannerOrder["urgency"],
    dueDate: form.dueDate || null,
    startOn: form.startOn || today,
    startTime: form.startTime || null,
    note: null,
  };
  const estimate =
    validQty && form.machine
      ? estimateAtEnd(draft, form.machine, queueOf(form.machine), tables, today)
      : null;
  // with no machine chosen: where it would end soonest (any machine may run any mold)
  const best =
    validQty && !form.machine && dieId && !splitting
      ? machines
          .map((m) => estimateAtEnd(draft, m, queueOf(m), tables, today))
          .filter((e) => e.end !== null)
          // ties: machines where this mold was measured first
          .sort((a, b) => a.end! - b.end! || Number(b.rate?.onMachine) - Number(a.rate?.onMachine))
          .slice(0, 3)
      : [];

  // split: each machine's rate and when it is free → recommended pieces, then when each ends
  const splitOptions = splitMachines.map((m) => {
    const free = estimateAtEnd({ ...draft, quantity: 0 }, m, queueOf(m), tables, today);
    return {
      machine: m,
      piecesPerHour: free.rate?.piecesPerHour ?? null,
      freeAt: free.problem ? null : free.start,
      problem: free.problem,
    };
  });
  const recommended = new Map(
    recommendSplit(validQty ? quantity : 0, splitOptions).map((x) => [x.machine, x.quantity]),
  );
  const splitRows = splitOptions.map((o) => {
    const typed = splitTyped[o.machine];
    const pieces =
      typed !== undefined && typed !== "" ? Number(typed) : recommended.get(o.machine)!;
    const ends =
      Number.isInteger(pieces) && pieces > 0
        ? estimateAtEnd(
            { ...draft, quantity: pieces },
            o.machine,
            queueOf(o.machine),
            tables,
            today,
          )
        : null;
    return { ...o, pieces, recommended: recommended.get(o.machine)!, ends };
  });
  const splitTotal = splitRows.reduce(
    (sum, x) => sum + (Number.isFinite(x.pieces) ? x.pieces : 0),
    0,
  );
  // the projection drawn on the week: each machine of the split, or the one machine chosen
  // (not while editing: an edited order keeps its place in the queue, this one goes last)
  const preview = editingId
    ? []
    : splitting
      ? splitRows.flatMap((x) => (x.ends && x.ends.end !== null ? [x.ends] : []))
      : estimate && estimate.end !== null
        ? [estimate]
        : [];
  const previewKey = preview
    .map((p) => `${p.order.machine}|${p.start}|${p.end}|${p.order.quantity}|${p.late}`)
    .join(";");
  useEffect(() => {
    onPreview(preview);
    // `preview` is rebuilt every render: the key says when it really changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, form.partNumber, form.urgency]);
  useEffect(() => () => onPreview([]), [onPreview]);

  const startSplit = (ms: string[]) => {
    setSplitting(true);
    setSplitMachines(ms);
    setSplitTyped({});
    set({ machine: "" });
  };

  const save = async () => {
    setMessage("");
    if (splitting && !editingId) return saveSplit();
    const checked = validateOrder(form, today);
    if ("errors" in checked) return setErrors(checked.errors);
    setBusy(true);
    try {
      const res = await fetch(
        editingId ? `/api/planner/orders?id=${editingId}` : "/api/planner/orders",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setErrors(body.errors ?? [body.error ?? `Error ${res.status}`]);
      setMessage(
        editingId
          ? `✓ Orden #${editingId} corregida.`
          : `✓ Orden #${body.ids[0]} agregada${form.machine ? ` a ${form.machine}` : " (sin máquina: arrástrala al programa)"}.`,
      );
      setErrors([]);
      if (editingId) stop();
      else set({ quantity: "", dueDate: "", note: "" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const saveSplit = async () => {
    const checked = validateOrder({ ...form, machine: "" }, today);
    if ("errors" in checked) return setErrors(checked.errors);
    if (splitTotal !== quantity)
      return setErrors([
        `El reparto suma ${splitTotal.toLocaleString("es-MX")} piezas y la orden es de ${quantity.toLocaleString("es-MX")}.`,
      ]);
    setBusy(true);
    try {
      const res = await fetch("/api/planner/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          machine: "",
          split: splitRows.map((x) => ({ machine: x.machine, quantity: x.pieces })),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setErrors(body.errors ?? [body.error ?? `Error ${res.status}`]);
      setErrors([]);
      setMessage(
        `✓ Orden repartida en ${body.ids.length} máquinas: ${splitRows
          .filter((x) => x.pieces > 0)
          .map((x) => `${x.machine} ${x.pieces.toLocaleString("es-MX")}`)
          .join(", ")}.`,
      );
      setSplitting(false);
      setSplitMachines([]);
      setSplitTyped({});
      set({ quantity: "", dueDate: "", note: "" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const input = inputClass;
  // field names in the main text color: the gray of labelClass read too faint on the white form
  const label = `${labelClass} text-ink!`;
  // help and notes under a field: regular weight, not the label's gray caps
  const help = "font-normal text-ink-3";
  // a chip that picks a part number or a mold
  const chip = "rounded-badge border px-1.5 py-0.5 text-xs transition-colors duration-150";
  return (
    <section className="flex flex-col gap-2.5 rounded-card border border-line bg-panel p-3 text-sm shadow-card">
      {editingId ? (
        <h2 className="flex items-center gap-2 text-sm font-semibold text-warn">
          Editando orden #{editingId}
          <button
            type="button"
            onClick={stop}
            className="ml-auto inline-flex items-center gap-1 rounded-control border border-line bg-panel px-1.5 py-0.5 text-xs font-medium text-ink hover:bg-hover"
          >
            <X size={12} aria-hidden />
            Cancelar
          </button>
        </h2>
      ) : (
        <h2 className="text-sm font-semibold text-ink">Nueva orden</h2>
      )}
      <label className={label}>
        Número de pieza
        <input
          list="planner-parts"
          value={form.partNumber}
          onChange={(e) => {
            const partNumber = e.target.value;
            const found = moldsForPart(partNumber, molds);
            // keep the mold if it makes the new part; a part made by a single mold picks it
            const keep = found.some((f) => f.mold.dieId === form.dieId.trim());
            set({
              partNumber,
              dieId: keep ? form.dieId : found.length === 1 ? found[0].mold.dieId : "",
            });
          }}
          className={input}
        />
        <datalist id="planner-parts">
          {partList.map(([p, d]) => (
            <option key={p} value={p}>
              {d ?? ""}
            </option>
          ))}
        </datalist>
      </label>
      <label className={label}>
        Molde
        <input
          list="planner-molds"
          value={form.dieId}
          onChange={(e) => {
            const dieId = e.target.value;
            const mold = molds.find((m) => m.dieId === dieId.trim());
            // a mold fills its part number when it makes exactly one concrete part (not an XX family)
            // and the part typed is not already one it makes
            const concrete = mold?.partNumbers.filter((p) => !/XX/i.test(p)) ?? [];
            const fits = mold?.partNumbers.some((p) => partMatches(p, form.partNumber));
            set(
              mold && !fits && concrete.length === 1
                ? { dieId, partNumber: concrete[0] }
                : { dieId },
            );
          }}
          placeholder="Escribe o elige el número de molde"
          className={input}
        />
        <datalist id="planner-molds">
          {(candidates.length ? candidates.map((c) => c.mold) : molds).map((m) => (
            <option key={m.dieId} value={m.dieId}>
              {m.partNumbers.join(", ")}
            </option>
          ))}
        </datalist>
        {chosen && !chosen.partNumbers.some((p) => partMatches(p, form.partNumber)) && (
          <span className="font-normal text-ink">
            Este molde hace:{" "}
            {chosen.partNumbers.length
              ? chosen.partNumbers.map((p) =>
                  /XX/i.test(p) ? (
                    <span
                      key={p}
                      className="mr-1 font-mono text-ink-3"
                      title="Familia del Excel (XX = cualquier dígito)"
                    >
                      {p}
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => set({ partNumber: p })}
                      className={`${chip} mr-1 border-line bg-panel font-mono font-semibold text-ink hover:bg-hover`}
                    >
                      {p}
                    </button>
                  ),
                )
              : "— (sin número de pieza en la tabla)"}
          </span>
        )}
        {candidates.length > 1 && (
          <span className="flex flex-wrap items-center gap-1 font-normal text-ink">
            {candidates.length} moldes hacen esta pieza:
            {candidates.map(({ mold, by }) => {
              const r = rateFor(mold.dieId, form.machine || null, tables);
              return (
                <button
                  key={mold.dieId}
                  type="button"
                  onClick={() => set({ dieId: mold.dieId })}
                  title={by === "wildcard" ? "Por familia XX del Excel" : undefined}
                  className={`${chip} ${form.dieId === mold.dieId ? "border-accent bg-selected text-ink" : "border-line bg-panel text-ink hover:bg-hover"}`}
                >
                  <b className="font-mono font-semibold">{mold.dieId}</b>
                  {by === "wildcard" && "*"} ·{" "}
                  {"missing" in r ? "sin rate" : `${fmtInt(r.piecesPerHour)} pz/h`}
                </button>
              );
            })}
          </span>
        )}
        {form.partNumber.trim() && !candidates.length && (
          <span className="font-normal text-warn">
            Ningún molde de la tabla hace esta pieza: escríbelo o agrégalo en «Moldes y rates».
          </span>
        )}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className={label}>
          Piezas a producir
          <input
            type="number"
            min={1}
            value={form.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
            className={input}
          />
        </label>
        <label className={label}>
          Se necesitan para
          <input
            type="date"
            value={form.dueDate}
            onChange={(e) => set({ dueDate: e.target.value })}
            className={input}
          />
        </label>
      </div>
      <div className={label}>
        Urgencia
        <div className="flex gap-3 py-0.5">
          {URGENCIES.map((u) => (
            <label key={u} className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <input
                type="radio"
                className="accent-accent"
                checked={form.urgency === u}
                onChange={() => set({ urgency: u })}
              />
              <UrgencyDot urgency={u} />
              {URGENCY_LABEL[u]}
            </label>
          ))}
        </div>
      </div>
      {!editingId && (
        <label className="flex items-center gap-1.5 text-xs font-medium text-ink">
          <input
            type="checkbox"
            className="accent-accent"
            checked={splitting}
            onChange={(e) => {
              if (e.target.checked) startSplit(form.machine ? [form.machine] : []);
              else {
                setSplitting(false);
                setSplitMachines([]);
              }
            }}
          />
          Repartir en varias máquinas
        </label>
      )}
      {splitting && (
        <SplitPicker
          machines={machines}
          chosen={splitMachines}
          onChange={(ms) => {
            setSplitMachines(ms);
            setSplitTyped({});
          }}
        />
      )}
      <div className="grid grid-cols-1 gap-2.5">
        <label className={`${label} ${splitting ? "hidden" : ""}`}>
          Máquina
          <select
            value={form.machine}
            onChange={(e) => set({ machine: e.target.value })}
            className={input}
          >
            <option value="">— sin máquina —</option>
            {machines.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <div className={label}>
          Empieza a correr
          <span className="flex gap-1">
            <input
              type="date"
              aria-label="Día de inicio"
              value={form.startOn}
              onChange={(e) => set({ startOn: e.target.value })}
              className={`${input} min-w-0 flex-1`}
            />
            <input
              type="time"
              aria-label="Hora de inicio"
              value={form.startTime}
              onChange={(e) => set({ startTime: e.target.value })}
              className={`${input} w-[6.5rem]`}
            />
          </span>
          <span className={help}>
            No antes de ese día y hora (sin hora = 00:00); si la máquina está ocupada, empieza al
            terminar lo anterior.
          </span>
        </div>
      </div>
      <label className={label}>
        Nota
        <input
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
          className={input}
        />
      </label>

      <div className="flex flex-col gap-0.5 rounded-control border border-line bg-canvas px-2.5 py-2 text-xs text-ink">
        {!dieId ? (
          <p className="text-ink-3">Elige el molde para calcular el tiempo.</p>
        ) : "missing" in rate ? (
          <p className="font-bold text-warn">
            ⚠ {rate.missing}: no se puede calcular cuándo termina.
          </p>
        ) : (
          <>
            <p>
              <b>Rate:</b> {fmtRate(rate)}
            </p>
            {validQty && (
              <p>
                <b>Tiempo de máquina:</b> {fmtHours(quantity / rate.piecesPerHour)}
              </p>
            )}
          </>
        )}
        {splitting && splitRows.length > 0 && (
          <div className="my-1">
            <b>Reparto recomendado</b>: que todas terminen al mismo tiempo (más piezas a la más
            rápida o a la que se desocupa antes).
            <div className="mt-1 relative overflow-x-auto">
              <table className="w-full [&_td]:py-0.5 [&_td]:pr-1.5 [&_th]:pr-1.5">
                <thead className="text-left text-[11px] text-ink-3">
                  <tr>
                    <th>Máquina</th>
                    <th className="text-right">Pz/h</th>
                    <th>Libre desde</th>
                    <th className="text-right">Piezas</th>
                    <th>Termina</th>
                  </tr>
                </thead>
                <tbody>
                  {splitRows.map((x) => (
                    <tr key={x.machine} className="border-t border-line">
                      <td className="font-mono font-semibold whitespace-nowrap">{x.machine}</td>
                      <td className="text-right tabular-nums">
                        {x.piecesPerHour ? (
                          fmtInt(x.piecesPerHour)
                        ) : (
                          <span className="text-warn">—</span>
                        )}
                      </td>
                      <td>
                        {x.freeAt === null ? (
                          <span className="text-warn">{x.problem}</span>
                        ) : (
                          fmtWhen(x.freeAt)
                        )}
                      </td>
                      <td className="text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Piezas en ${x.machine}`}
                          value={splitTyped[x.machine] ?? String(x.recommended)}
                          onChange={(e) =>
                            setSplitTyped((t) => ({ ...t, [x.machine]: e.target.value }))
                          }
                          className={`${input} tabular w-20 py-0.5! text-right ${splitTyped[x.machine] !== undefined ? "border-edge-warning!" : ""}`}
                        />
                      </td>
                      <td className={x.ends?.late ? "font-bold text-hold" : ""}>
                        {x.ends?.end ? fmtWhen(x.ends.end) : x.pieces === 0 ? "no recibe" : "—"}
                        {x.ends?.late && " ⚠"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={splitTotal === quantity ? "text-ok" : "font-bold text-hold"}>
              Suma {splitTotal.toLocaleString("es-MX")} de{" "}
              {validQty ? quantity.toLocaleString("es-MX") : "?"} piezas
              {Object.keys(splitTyped).length > 0 && (
                <button
                  type="button"
                  onClick={() => setSplitTyped({})}
                  className="ml-2 font-semibold text-accent underline underline-offset-2"
                >
                  Volver a la recomendación
                </button>
              )}
            </p>
          </div>
        )}
        {estimate && estimate.end !== null && (
          <p className={estimate.late ? "font-bold text-hold" : ""}>
            <b>En {form.machine}, al final de su fila:</b> {fmtWhen(estimate.start!)} →{" "}
            <b>{fmtWhen(estimate.end)}</b>
            {form.dueDate &&
              (estimate.late
                ? ` · ⚠ TARDE (se necesita el ${fmtDay(form.dueDate)})`
                : " · ✓ a tiempo")}
          </p>
        )}
        {estimate && estimate.end === null && estimate.problem && (
          <p className="font-bold text-warn">⚠ {estimate.problem}</p>
        )}
        {best.length > 0 && (
          <div>
            <b>Dónde terminaría antes</b> (al final de la fila de cada máquina):
            <ul className="ml-4 list-disc">
              {best.map((e) => (
                <li key={e.order.machine} className={e.late ? "text-hold" : ""}>
                  <button
                    type="button"
                    className="font-mono font-semibold text-accent underline underline-offset-2"
                    onClick={() => set({ machine: e.order.machine! })}
                  >
                    {e.order.machine}
                  </button>{" "}
                  termina {fmtWhen(e.end!)}
                  {e.late ? " · tarde" : ""}
                </li>
              ))}
            </ul>
            <span className="text-ink-3">Revisa que el molde le quede a esa máquina.</span>{" "}
            <button
              type="button"
              onClick={() => startSplit(best.map((e) => e.order.machine!))}
              className="font-semibold text-accent underline underline-offset-2"
            >
              Repartir entre estas {best.length}
            </button>
          </div>
        )}
      </div>

      {errors.length > 0 && (
        <ul
          role="alert"
          className="list-disc rounded-r-control border-l-[3px] border-l-edge-critical bg-hold-bg py-1.5 pr-2 pl-6 text-xs text-hold"
        >
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {message && <p className="text-xs font-semibold text-ok">{message}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={save}
        className={`${btnPrimary} w-full`}
      >
        {!busy && !editingId && <Plus size={14} aria-hidden />}
        {busy
          ? "Guardando…"
          : splitting && !editingId
            ? `Agregar repartida en ${splitRows.filter((x) => x.pieces > 0).length} máquinas`
            : editingId
              ? `Guardar cambios de la orden #${editingId}`
              : "Agregar orden"}
      </button>
    </section>
  );
}

const DOT: Record<PlannerOrder["urgency"], string> = {
  alta: "bg-hold",
  media: "bg-warn",
  baja: "bg-wait",
};

export function UrgencyDot({ urgency }: { urgency: PlannerOrder["urgency"] }) {
  return <span
      title={`Urgencia ${URGENCY_LABEL[urgency]}`}
      className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[urgency]}`}
    />;
}

/** Machines to split an order among: one checkbox each. */
function SplitPicker({
  machines,
  chosen,
  onChange,
}: {
  machines: string[];
  chosen: string[];
  onChange: (ms: string[]) => void;
}) {
  return (
    <div className="grid grid-cols-6 gap-x-2 gap-y-0.5 rounded-control border border-line bg-canvas p-1.5 text-xs text-ink">
      {machines.map((m) => (
        <label key={m} className="flex items-center gap-1 whitespace-nowrap" title={m}>
          <input
            type="checkbox"
            className="accent-accent"
            aria-label={m}
            checked={chosen.includes(m)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? machines.filter((x) => x === m || chosen.includes(x))
                  : chosen.filter((x) => x !== m),
              )
            }
          />
          {m.replace("DCM ", "")}
        </label>
      ))}
    </div>
  );
}
