"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { fmtInt } from "@/planner/format";
import { SOURCE_LABEL, moldsForPart, type MachineRate, type MoldRate } from "@/planner/schedule";
import { paginate } from "@/warehouse/filter";
import type { Part } from "./order-form";

type Status = "" | "rate" | "no-cavities" | "no-shots";

const hasRate = (m: MoldRate) => m.cavities !== null && m.shotsPerHour !== null;

/**
 * Every mold with its cavities and shots/h, where each figure comes from, and which are missing.
 * Figures can be corrected here (saved as "Manual", never overwritten by an import).
 */
export function MoldsTable({
  molds,
  machineRates,
  machines,
  parts,
}: {
  molds: MoldRate[];
  machineRates: MachineRate[];
  machines: string[];
  parts: Part[];
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const [showOrphans, setShowOrphans] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const byDie = useMemo(() => {
    const m = new Map<string, MachineRate[]>();
    for (const r of machineRates) m.set(r.dieId, [...(m.get(r.dieId) ?? []), r]);
    return m;
  }, [machineRates]);
  // Atlas part numbers no mold of the table makes
  const orphans = useMemo(
    () => parts.filter((p) => moldsForPart(p.partNumber, molds).length === 0),
    [parts, molds],
  );

  const q = text.trim().toUpperCase().replace(/[\s-]/g, "");
  const filtered = molds.filter((m) => {
    if (status === "rate" && !hasRate(m)) return false;
    if (status === "no-cavities" && m.cavities !== null) return false;
    if (status === "no-shots" && m.shotsPerHour !== null) return false;
    if (!q) return true;
    const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, "");
    return norm(m.dieId).includes(q) || m.partNumbers.some((p) => norm(p).includes(q));
  });
  const shown = paginate(filtered, page);
  const counts = {
    all: molds.length,
    rate: molds.filter(hasRate).length,
    noCav: molds.filter((m) => m.cavities === null).length,
    noShots: molds.filter((m) => m.shotsPerHour === null).length,
  };

  const sync = async () => {
    setBusy(true);
    setSyncMsg("Leyendo Symphony… (tarda cerca de un minuto)");
    try {
      const res = await fetch("/api/planner/sync", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      setSyncMsg(
        res.ok
          ? `✓ ${body.read.length} moldes montados leídos de Symphony.`
          : `No se pudo: ${body.error ?? res.status}`,
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const input = "rounded border border-line px-1 py-0.5";
  return (
    <section className="flex flex-col gap-2 rounded border-2 border-ink bg-panel p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-base font-black">Moldes, cavidades y rate</h2>
        <span>
          <b>{counts.all}</b> moldes · <b className="text-ok">{counts.rate}</b> con rate (cavidades
          y tiros/h) · <b className="text-warn">{counts.noCav}</b> sin cavidades ·{" "}
          <b className="text-warn">{counts.noShots}</b> sin tiros/h
        </span>
        <button
          type="button"
          onClick={() => setShowOrphans((v) => !v)}
          className="text-xs font-bold text-warn underline"
        >
          {orphans.length} números de pieza de Atlas sin molde
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={sync}
          className="ml-auto rounded border-2 border-ink px-2 py-0.5 text-xs font-bold disabled:opacity-50"
        >
          Leer moldes montados de Symphony
        </button>
      </div>
      <p className="text-xs text-ink-3">
        pz/h = tiros/h × cavidades. Fuentes: <b>Excel</b> = «Db personal.xlsm», hoja Sheet1 (si el
        Excel trae dos valores distintos para un molde, se deja vacío); <b>Symphony</b> = el molde
        montado en cada máquina (solo sabe el de ahora); <b>Manual</b> = corregido aquí. Un rate
        medido en una máquina gana sobre el del molde en esa máquina.
      </p>
      {syncMsg && <p className="text-xs font-bold">{syncMsg}</p>}
      {showOrphans && (
        <div className="max-h-48 overflow-y-auto rounded border border-warn bg-warn-bg p-2 text-xs">
          <p className="mb-1 font-bold text-warn">
            Estos números de pieza de Atlas no tienen molde en la tabla (no se les puede calcular
            rate). Muchos pueden ser de maquinado, no de die cast.
          </p>
          <p className="font-mono">{orphans.map((p) => p.partNumber).join(" · ")}</p>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-xs font-semibold">
          Buscar
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPage(1);
            }}
            placeholder="N° de pieza o N° de molde"
            className={`${input} w-64`}
          />
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-semibold">
          Mostrar
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as Status);
              setPage(1);
            }}
            className={input}
          >
            <option value="">Todos ({counts.all})</option>
            <option value="rate">Con rate ({counts.rate})</option>
            <option value="no-cavities">Sin cavidades ({counts.noCav})</option>
            <option value="no-shots">Sin tiros/h ({counts.noShots})</option>
          </select>
        </label>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-ink-3">
          <tr>
            <th className="py-1">Molde</th>
            <th>N° de pieza</th>
            <th className="text-right">Cavidades</th>
            <th className="text-right">Tiros/h</th>
            <th className="text-right">Pz/h</th>
            <th className="pl-3">Fuente</th>
            <th>Rate por máquina</th>
            <th>Nota</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.rows.map((m) =>
            editing === m.dieId ? (
              <MoldEditor
                key={m.dieId}
                mold={m}
                rates={byDie.get(m.dieId) ?? []}
                machines={machines}
                onDone={() => {
                  setEditing(null);
                  router.refresh();
                }}
              />
            ) : (
              <tr key={m.dieId} className="border-t border-line align-top">
                <td className="py-0.5 font-bold">{m.dieId}</td>
                <td>{m.partNumbers.join(", ") || <span className="text-warn">—</span>}</td>
                <td className="text-right tabular-nums">
                  {m.cavities ?? <span className="font-bold text-warn">falta</span>}
                </td>
                <td className="text-right tabular-nums">
                  {m.shotsPerHour?.toLocaleString("es-MX", { maximumFractionDigits: 1 }) ?? (
                    <span className="font-bold text-warn">falta</span>
                  )}
                </td>
                <td className="text-right font-bold tabular-nums">
                  {hasRate(m) ? fmtInt(m.cavities! * m.shotsPerHour!) : "—"}
                </td>
                <td className="pl-3">{SOURCE_LABEL[m.source]}</td>
                <td>
                  {(byDie.get(m.dieId) ?? []).map((r) => (
                    <span key={r.machine} className="mr-2 whitespace-nowrap">
                      {r.machine}: <b>{fmtInt(r.cavities * r.shotsPerHour)}</b> pz/h (
                      {SOURCE_LABEL[r.source]})
                    </span>
                  ))}
                </td>
                <td className="text-ink-3">{m.note}</td>
                <td className="text-right">
                  <button
                    type="button"
                    onClick={() => setEditing(m.dieId)}
                    className="rounded border border-ink px-1"
                  >
                    Editar
                  </button>
                </td>
              </tr>
            ),
          )}
          {shown.rows.length === 0 && (
            <tr>
              <td colSpan={9} className="py-2 text-center text-ink-3">
                Ningún molde coincide.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="flex items-center gap-1 text-xs">
        <span className="mr-auto text-ink-3">
          {shown.from}–{shown.to} de {filtered.length}
        </span>
        <button
          type="button"
          disabled={shown.page === 1}
          onClick={() => setPage(shown.page - 1)}
          className="rounded border border-line px-2 font-bold disabled:opacity-40"
        >
          ‹ Anterior
        </button>
        <span className="px-2 tabular-nums">
          {shown.page} / {shown.pages}
        </span>
        <button
          type="button"
          disabled={shown.page === shown.pages}
          onClick={() => setPage(shown.page + 1)}
          className="rounded border border-line px-2 font-bold disabled:opacity-40"
        >
          Siguiente ›
        </button>
      </div>
      <NewMold onDone={() => router.refresh()} />
    </section>
  );
}

async function put(body: object): Promise<string | null> {
  const res = await fetch("/api/planner/molds", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return null;
  const b = await res.json().catch(() => ({}));
  return (b.errors ?? [b.error ?? `Error ${res.status}`]).join(" ");
}

/** Row editor: the mold's default figures and its figures per machine. */
function MoldEditor({
  mold,
  rates,
  machines,
  onDone,
}: {
  mold: MoldRate;
  rates: MachineRate[];
  machines: string[];
  onDone: () => void;
}) {
  const [parts, setParts] = useState(mold.partNumbers.join(", "));
  const [cav, setCav] = useState(mold.cavities ? String(mold.cavities) : "");
  const [shots, setShots] = useState(mold.shotsPerHour ? String(mold.shotsPerHour) : "");
  const [machine, setMachine] = useState("");
  const [mCav, setMCav] = useState("");
  const [mShots, setMShots] = useState("");
  const [error, setError] = useState("");
  const input = "rounded border border-line px-1 py-0.5";

  const saveMold = async () => {
    const e = await put({
      dieId: mold.dieId,
      partNumbers: parts.split(",").map((p) => p.trim()),
      cavities: cav,
      shotsPerHour: shots,
    });
    if (e) return setError(e);
    onDone();
  };
  const saveMachine = async () => {
    const e = await put({ dieId: mold.dieId, machine, cavities: mCav, shotsPerHour: mShots });
    if (e) return setError(e);
    onDone();
  };
  const dropMachine = async (m: string) => {
    if (!confirm(`¿Quitar el rate propio de ${mold.dieId} en ${m}?`)) return;
    await fetch(
      `/api/planner/molds?die=${encodeURIComponent(mold.dieId)}&machine=${encodeURIComponent(m)}`,
      { method: "DELETE" },
    );
    onDone();
  };

  return (
    <tr className="border-t border-line bg-warn-bg align-top">
      <td colSpan={9} className="p-2">
        <div className="flex flex-wrap items-end gap-2">
          <b className="self-center text-sm">{mold.dieId}</b>
          <label className="flex flex-col text-xs font-semibold">
            N° de pieza (separados por coma)
            <input
              value={parts}
              onChange={(e) => setParts(e.target.value)}
              className={`${input} w-72`}
            />
          </label>
          <label className="flex flex-col text-xs font-semibold">
            Cavidades
            <input
              type="number"
              min={1}
              value={cav}
              onChange={(e) => setCav(e.target.value)}
              className={`${input} w-20`}
            />
          </label>
          <label className="flex flex-col text-xs font-semibold">
            Tiros/h
            <input
              type="number"
              min={0}
              step="any"
              value={shots}
              onChange={(e) => setShots(e.target.value)}
              className={`${input} w-20`}
            />
          </label>
          <button
            type="button"
            onClick={saveMold}
            className="rounded border-2 border-ink bg-ink px-2 font-bold text-white"
          >
            Guardar molde
          </button>
          <button
            type="button"
            onClick={onDone}
            className="rounded border border-line px-2 font-bold"
          >
            Cerrar
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <span className="self-center text-xs font-bold">Rate en una máquina:</span>
          {rates.map((r) => (
            <span key={r.machine} className="rounded border border-line bg-panel px-1 text-xs">
              {r.machine}: {r.cavities} cav ×{" "}
              {r.shotsPerHour.toLocaleString("es-MX", { maximumFractionDigits: 1 })} tiros/h (
              {SOURCE_LABEL[r.source]}){" "}
              <button
                type="button"
                onClick={() => dropMachine(r.machine)}
                className="font-bold text-hold"
              >
                ×
              </button>
            </span>
          ))}
          <select value={machine} onChange={(e) => setMachine(e.target.value)} className={input}>
            <option value="">Máquina…</option>
            {machines.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            placeholder="cav"
            value={mCav}
            onChange={(e) => setMCav(e.target.value)}
            className={`${input} w-16`}
          />
          <input
            type="number"
            min={0}
            step="any"
            placeholder="tiros/h"
            value={mShots}
            onChange={(e) => setMShots(e.target.value)}
            className={`${input} w-20`}
          />
          <button
            type="button"
            disabled={!machine}
            onClick={saveMachine}
            className="rounded border border-ink px-2 font-bold disabled:opacity-40"
          >
            Guardar en máquina
          </button>
        </div>
        {error && <p className="mt-1 text-xs font-bold text-hold">{error}</p>}
      </td>
    </tr>
  );
}

/** A mold that is in neither the Excel nor Symphony. */
function NewMold({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [dieId, setDieId] = useState("");
  const [error, setError] = useState("");
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="self-start text-xs font-bold underline"
      >
        + Agregar un molde que no está en la tabla
      </button>
    );
  return (
    <div className="flex items-end gap-2 text-xs">
      <label className="flex flex-col font-semibold">
        Número de molde
        <input
          value={dieId}
          onChange={(e) => setDieId(e.target.value)}
          className="rounded border border-line px-1 py-0.5"
        />
      </label>
      <button
        type="button"
        onClick={async () => {
          const e = await put({ dieId, partNumbers: [], cavities: "", shotsPerHour: "" });
          if (e) return setError(e);
          setOpen(false);
          setDieId("");
          onDone();
        }}
        className="rounded border border-ink px-2 font-bold"
      >
        Crear (luego edítalo)
      </button>
      {error && <span className="font-bold text-hold">{error}</span>}
    </div>
  );
}
