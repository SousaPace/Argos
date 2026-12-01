"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ErpRow } from "@/planner/erp-schedule";
import { fmtDay, fmtInt } from "@/planner/format";
import { Banner, btnPrimary, btnSecondary, table } from "@/ui/kit";
import { Eye, Upload, X } from "lucide-react";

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
    <section className="flex flex-col gap-2 rounded-card border border-line bg-panel p-3 text-sm shadow-card">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold text-ink">
          Importar el programa del ERP (Molding Schedule)
        </h2>
        <button type="button" onClick={onClose} className={`${btnSecondary} ml-auto`}>
          <X size={14} aria-hidden />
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
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }}
          className="text-xs text-ink-3 file:mr-2 file:cursor-pointer file:rounded-control file:border file:border-line file:bg-panel file:px-2 file:py-1 file:text-xs file:font-semibold file:text-ink hover:file:bg-hover"
        />
        <button
          type="button"
          disabled={!file || busy}
          onClick={() => send("preview")}
          className={btnSecondary}
        >
          <Eye size={14} aria-hidden />
          Ver qué se importaría
        </button>
      </div>
      {error && (
        <Banner tone="critical" compact>
          {error}
        </Banner>
      )}
      {result && (
        <div className="flex flex-col gap-1 text-xs">
          {result.applied ? (
            <Banner tone="success" compact>
              ✓ {result.add.length} órdenes importadas.
            </Banner>
          ) : (
            <p className="text-ink">
              <b className="tabular">{result.add.length}</b> órdenes nuevas ·{" "}
              <b className="tabular">{result.existing.length}</b> ya estaban en el plan (no se tocan)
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
              <div className="max-h-72 relative overflow-auto rounded-control border border-line">
                <table className={table.table}>
                  <thead className={table.thead}>
                    <tr>
                      <th className={table.th}>Máquina</th>
                      <th className={table.th}>Shop order</th>
                      <th className={table.th}>N° de pieza</th>
                      <th className={table.th}>Molde</th>
                      <th className={table.thNum}>Cav</th>
                      <th className={table.thNum}>Faltan</th>
                      <th className={table.th}>Inicio ERP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.add.map((r) => (
                      <tr key={r.shopOrder} className={table.tr}>
                        <td className={`${table.td} ${table.mono} font-semibold`}>{r.machine}</td>
                        <td className={`${table.td} ${table.mono}`}>{r.shopOrder}</td>
                        <td className={`${table.td} ${table.mono}`}>{r.partNumber}</td>
                        <td className={`${table.td} ${table.mono}`}>{r.dieId}</td>
                        <td className={table.tdNum}>{r.cavities ?? "—"}</td>
                        <td className={table.tdNum}>{fmtInt(r.toMake)}</td>
                        <td className={table.td}>{r.startDate ? fmtDay(r.startDate) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => send("apply")}
                className={`${btnPrimary} self-start`}
              >
                <Upload size={14} aria-hidden />
                Importar {result.add.length} órdenes
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
