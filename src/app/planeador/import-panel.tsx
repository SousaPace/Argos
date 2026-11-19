"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ErpRow } from "@/planner/erp-schedule";
import { fmtDay, fmtInt } from "@/planner/format";

type Result = {
  applied: boolean;
  add: ErpRow[];
  existing: string[];
  skipped: { reason: string; count: number }[];
};

/**
 * Import of the ERP's "Molding Schedule report" (Schedule By Date By Operation): first a preview
 * of what would be added, then the import itself.
 */
export function ImportPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (mode: "preview" | "apply") => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("mode", mode);
      const res = await fetch("/api/planner/import", { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setError(json.error ?? `Error ${res.status}`);
      setResult(json);
      if (mode === "apply") router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-2 rounded border-2 border-ink bg-panel p-3 text-sm">
      <div className="flex items-center gap-2">
        <h2 className="font-black">Importar el programa del ERP (Molding Schedule)</h2>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded border border-line px-2 text-xs font-bold"
        >
          Cerrar
        </button>
      </div>
      <p className="text-xs text-ink-3">
        Sube el reporte «Schedule By Date By Operation» en .xlsx. Se toman solo las operaciones de
        die cast (42H + toneladas + número de máquina: 42H0643 = DCM 43) con piezas por hacer; las
        shop orders que ya están en el plan no se tocan. El reporte no trae fecha requerida ni
        urgencia: entran como urgencia Media y sin fecha, para que las completes. Si su fecha de
        inicio ya pasó, empiezan hoy.
      </p>
      <div className="flex items-center gap-2">
        <input
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }}
          className="text-xs"
        />
        <button
          type="button"
          disabled={!file || busy}
          onClick={() => send("preview")}
          className="rounded border-2 border-ink px-2 font-bold disabled:opacity-40"
        >
          Ver qué se importaría
        </button>
      </div>
      {error && <p className="text-xs font-bold text-hold">{error}</p>}
      {result && (
        <div className="flex flex-col gap-1 text-xs">
          {result.applied ? (
            <p className="font-bold text-ok">✓ {result.add.length} órdenes importadas.</p>
          ) : (
            <p>
              <b>{result.add.length}</b> órdenes nuevas · <b>{result.existing.length}</b> ya estaban
              en el plan (no se tocan)
              {result.skipped.map((s) => (
                <span key={s.reason}>
                  {" "}
                  · {s.count} omitidas: {s.reason.toLowerCase()}
                </span>
              ))}
            </p>
          )}
          {!result.applied && result.add.length > 0 && (
            <>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full">
                  <thead className="sticky top-0 bg-panel text-left text-ink-3">
                    <tr>
                      <th>Máquina</th>
                      <th>Shop order</th>
                      <th>N° de pieza</th>
                      <th>Molde</th>
                      <th className="text-right">Cav</th>
                      <th className="text-right">Faltan</th>
                      <th>Inicio ERP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.add.map((r) => (
                      <tr key={r.shopOrder} className="border-t border-line">
                        <td className="font-bold">{r.machine}</td>
                        <td>{r.shopOrder}</td>
                        <td>{r.partNumber}</td>
                        <td>{r.dieId}</td>
                        <td className="text-right">{r.cavities ?? "—"}</td>
                        <td className="text-right tabular-nums">{fmtInt(r.toMake)}</td>
                        <td>{r.startDate ? fmtDay(r.startDate) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => send("apply")}
                className="self-start rounded border-2 border-ink bg-ink px-3 py-1 font-black text-white disabled:opacity-50"
              >
                Importar {result.add.length} órdenes
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
