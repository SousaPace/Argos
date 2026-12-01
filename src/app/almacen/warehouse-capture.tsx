"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  CircleCheck,
  FileSpreadsheet,
  FilterX,
  Map as MapIcon,
  Pencil,
  Save,
  Search,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { PartRoutes } from "@/atlas/part-route";
import {
  BOXES_PER_POSITION,
  RACK_POSITIONS,
  UNKNOWN_PART,
  isArea,
  misplaced,
  missingFields,
  summarize,
  zoneOf,
  type Zone,
  type Rack,
  type WarehouseBox,
} from "@/warehouse/racks";
import { NO_FILTER, filterBoxes, paginate, type BoxFilter } from "@/warehouse/filter";
import { SHOP_ORDER, shopOrderFrom, validateBox, type BoxInput } from "@/warehouse/validate";
import { suggestPlaces } from "@/warehouse/suggest";
import {
  Badge,
  Banner,
  PageHeader,
  Panel,
  btnPrimary,
  btnSecondary,
  inputClass,
  labelClass,
  table,
} from "@/ui/kit";
import { UI } from "@/ui/tokens";

export function WarehouseCapture({
  racks,
  areas,
  boxes,
  routes,
  today,
}: {
  racks: Rack[];
  /** AD areas of the plan (one "side" each, no numbered positions). */
  areas: Rack[];
  boxes: WarehouseBox[];
  routes: PartRoutes;
  today: string;
}) {
  // every place a box can be captured in
  const places = useMemo(() => [...racks, ...areas], [racks, areas]);
  const router = useRouter();
  const blank: BoxInput = {
    kind: "FG",
    partNumber: "",
    wipStep: "",
    rack: racks[0]?.name ?? "",
    side: racks[0]?.sides[0] ?? "",
    position: "",
    pieces: "",
    addedOn: today,
    shopOrder: "",
    shopOrderDate: "",
    copies: 1,
  };
  const [form, setForm] = useState<BoxInput>(blank);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<BoxFilter>(NO_FILTER);
  const [page, setPage] = useState(1);
  // box being edited (null = adding new boxes)
  const [editing, setEditing] = useState<number | null>(null);
  const set = (patch: Partial<BoxInput>) => setForm((f) => ({ ...f, ...patch }));

  /** Loads a box into the form to correct it. */
  const startEdit = (b: WarehouseBox) => {
    setEditing(b.id);
    setErrors([]);
    setMessage("");
    setForm({
      kind: b.kind,
      partNumber: b.partNumber ?? "",
      // a route step is chosen by its sequence; a step typed by hand is kept as typed
      wipStep: b.wipStepSeq ? String(b.wipStepSeq) : (b.wipStepCode ?? ""),
      rack: b.rack,
      side: b.side,
      position: b.position ? String(b.position) : "",
      pieces: b.pieces ? String(b.pieces) : "",
      addedOn: b.addedOn ?? "",
      shopOrder: /^424(\d{4})\/1$/.exec(b.shopOrder ?? "")?.[1] ?? "",
      shopOrderDate: b.shopOrderDate ?? "",
      copies: 1,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const stopEdit = () => {
    setEditing(null);
    setErrors([]);
    setForm(blank);
  };

  const route = routes[form.partNumber.trim()];
  // boxes already at the chosen position (the server checks again when saving)
  const occupied = boxes.filter(
    (b) =>
      b.id !== editing &&
      b.rack === form.rack &&
      b.side === form.side &&
      String(b.position) === form.position,
  ).length;
  const rack = places.find((r) => r.name === form.rack);
  const inArea = isArea(form.rack);
  const kindNow = form.kind === "WIP" ? "WIP" : "FG";
  const zone = zoneOf(form.rack, form.side);
  const wrongZone = misplaced({ kind: kindNow, rack: form.rack, side: form.side });
  // positions of the box's own zone with room, same part first (only while adding)
  const suggestions = editing
    ? []
    : suggestPlaces(
        kindNow,
        form.partNumber,
        racks,
        boxes.filter((b) => b.id !== editing),
      );
  const partNumbers = useMemo(() => Object.keys(routes).sort(), [routes]);
  const filtered = filterBoxes(boxes, filter);
  const shown = paginate(filtered, page);
  const filtering = JSON.stringify(filter) !== JSON.stringify(NO_FILTER);
  // any filter change goes back to the first page
  const setFilterTo = (patch: Partial<BoxFilter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
  };
  // what the box being typed will lack (saved anyway, marked incomplete)
  const willMiss = missingFields({
    id: 0,
    kind: form.kind === "WIP" ? "WIP" : "FG",
    partNumber: form.partNumber.trim() || null,
    wipStepCode: form.wipStep.trim() || null,
    wipStepSeq: null,
    rack: form.rack,
    side: form.side,
    position: Number(form.position) || null,
    pieces: Number(form.pieces) || null,
    addedOn: form.addedOn || null,
    shopOrder: shopOrderFrom(form.shopOrder) === null ? null : "x",
    shopOrderDate: form.shopOrderDate || null,
  });

  const save = async () => {
    setMessage("");
    const checked = validateBox(form, { racks: places, route, today, occupied });
    if ("errors" in checked) return setErrors(checked.errors);
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/warehouse?id=${editing}` : "/api/warehouse", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setErrors(body.errors ?? [body.error ?? `Error ${res.status}`]);
      setErrors([]);
      if (editing) {
        setMessage(`✓ Caja #${editing} corregida${willMiss.length ? " (sigue INCOMPLETA)" : ""}.`);
        setEditing(null);
        setForm(blank);
        router.refresh();
        return;
      }
      setMessage(
        `✓ ${body.ids.length} caja${body.ids.length > 1 ? "s" : ""} ${form.partNumber.trim() || UNKNOWN_PART} en ${form.rack}${form.position ? `, posición ${form.side}${form.position}` : ` lado ${form.side}`}${willMiss.length ? " (INCOMPLETA)" : ""}.`,
      );
      // keep the rest of the form: the next box usually shares rack, dates or shop order
      set({ copies: 1 });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (b: WarehouseBox) => {
    const reason = prompt(
      `¿Por qué se borra la caja #${b.id} (${b.partNumber ?? UNKNOWN_PART}, ${b.rack} ${b.side}${b.position ?? ""})?`,
    );
    if (!reason?.trim()) return;
    const res = await fetch(
      `/api/warehouse?id=${b.id}&reason=${encodeURIComponent(reason.trim())}`,
      { method: "DELETE" },
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return alert(body.error ?? `Error ${res.status}`);
    router.refresh();
  };

  // compact variants of the kit's controls for this dense capture form
  const input = `${inputClass} py-1`;
  const label = labelClass;
  const radio = "accent-accent";
  return (
    <div className="flex min-h-dvh flex-col gap-3 bg-canvas p-3 text-sm text-ink">
      <PageHeader
        title="Almacén de FG · captura de cajas"
        subtitle="Captura manual (base de Argos, no Atlas). Una fila = una caja."
        right={
          <>
            <Link href="/" className={btnSecondary}>
              <MapIcon size={14} aria-hidden />
              Mapa
            </Link>
            <a href="/api/warehouse/export" className={btnSecondary}>
              <FileSpreadsheet size={14} aria-hidden />
              Exportar a Excel
            </a>
          </>
        }
      />

      {racks.length === 0 && (
        <Banner tone="critical">
          El plano oficial no tiene racks con letras (A/B … M): ponles etiqueta en el editor.
        </Banner>
      )}

      <div className="grid grid-cols-[24rem_1fr] items-start gap-3">
        <Panel
          title={
            editing ? (
              <span className="text-warn">Editando caja #{editing}</span>
            ) : (
              "Agregar caja"
            )
          }
          actions={
            editing ? (
              <button type="button" onClick={stopEdit} className={btnSecondary}>
                <X size={14} aria-hidden />
                Cancelar
              </button>
            ) : undefined
          }
          bodyClassName="flex flex-col gap-2.5 px-3 pb-3"
        >
          <div className="flex gap-4">
            {(["FG", "WIP"] as const).map((k) => (
              <label key={k} className="flex items-center gap-1.5 font-semibold">
                <input
                  type="radio"
                  checked={form.kind === k}
                  onChange={() => set({ kind: k })}
                  className={radio}
                />
                {k === "FG" ? "FG (terminado)" : "WIP (en proceso)"}
              </label>
            ))}
          </div>
          <label className={label}>
            Número de pieza
            <input
              list="part-numbers"
              value={form.partNumber}
              onChange={(e) => set({ partNumber: e.target.value, wipStep: "" })}
              className={`${input} font-mono`}
            />
            <datalist id="part-numbers">
              {partNumbers.map((p) => (
                <option key={p} value={p}>
                  {routes[p].description ?? ""}
                </option>
              ))}
            </datalist>
            <span className={route ? "font-normal text-ink-3" : "font-normal text-warn"}>
              {!form.partNumber.trim()
                ? "Escribe o elige de la lista de Atlas (vacío si no se sabe)."
                : route
                  ? (route.description ?? "En Atlas")
                  : "No está en el catálogo de Atlas (se guarda igual)."}
            </span>
          </label>
          {form.kind === "WIP" && (
            <label className={label}>
              Paso en el que se quedó
              {route?.steps.length ? (
                <select
                  value={form.wipStep}
                  onChange={(e) => set({ wipStep: e.target.value })}
                  className={input}
                >
                  <option value="">— no se sabe —</option>
                  {route.steps.map((s) => (
                    <option key={s.sequence} value={String(s.sequence)}>
                      {s.sequence}. {s.processCode} {s.processName ?? ""}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={form.wipStep}
                  onChange={(e) => set({ wipStep: e.target.value })}
                  placeholder="Sin ruta en Atlas: escribe el paso (o vacío)"
                  className={input}
                />
              )}
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>
              Rack o área
              <select
                value={form.rack}
                onChange={(e) => {
                  const r = places.find((x) => x.name === e.target.value);
                  set({
                    rack: e.target.value,
                    side: r?.sides[0] ?? "",
                    ...(isArea(e.target.value) ? { position: "" } : {}),
                  });
                }}
                className={input}
              >
                <optgroup label="Racks (A–E WIP · F–M FG)">
                  {racks.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </optgroup>
                {areas.length > 0 && (
                  <optgroup label="Áreas">
                    {areas.map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name} · {zoneOf(r.name, r.name)?.label ?? "función sin definir"}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <div className={label}>
              {inArea ? "Zona" : "Lado"}
              <div className="flex gap-3 py-1">
                {inArea && <ZoneTag zone={zone} />}
                {!inArea &&
                  rack?.sides.map((s) => (
                    <label key={s} className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                      <input
                        type="radio"
                        checked={form.side === s}
                        onChange={() => set({ side: s })}
                        className={radio}
                      />
                      <span className="font-mono">{s}</span>
                    </label>
                  ))}
              </div>
            </div>
          </div>
          {!inArea && zone && (
            <p className="-mt-1 text-xs text-ink-3">
              Zona: <ZoneTag zone={zone} />
            </p>
          )}
          {wrongZone && (
            <Banner tone="warning" compact>
              <b>{wrongZone}.</b> Se puede guardar, pero revisa que sea el lugar correcto.
            </Banner>
          )}
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="font-medium text-ink-3">Sugerido para {kindNow}:</span>
              {suggestions.map((g) => (
                <button
                  key={`${g.rack}${g.side}${g.position}`}
                  type="button"
                  onClick={() => set({ rack: g.rack, side: g.side, position: String(g.position) })}
                  className="rounded-control border border-line bg-panel px-1.5 py-0.5 font-semibold transition-colors duration-150 hover:border-accent hover:bg-selected"
                  title={`${g.rack}, lado ${g.side}, posición ${g.position}: ${g.used} de ${BOXES_PER_POSITION} cajas${g.samePart ? `, ${g.samePart} de esta pieza` : ""}`}
                >
                  <span className="font-mono">
                    {g.side}
                    {g.position}
                  </span>{" "}
                  <span className="tabular font-normal text-ink-3">
                    {g.samePart ? `misma pieza · ${g.used}/${BOXES_PER_POSITION}` : "vacía"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {inArea ? (
            <p className="text-xs text-ink-3">Las áreas no tienen posiciones numeradas.</p>
          ) : (
            <label className={label}>
              Posición en el rack (1 a {RACK_POSITIONS})
              <span className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={RACK_POSITIONS}
                  value={form.position}
                  onChange={(e) => set({ position: e.target.value })}
                  className={`${input} tabular w-20`}
                />
                <b className="font-mono text-base text-ink">
                  {form.position ? `${form.side}${form.position}` : `${form.side}?`}
                </b>
                {form.position && (
                  <span
                    className={`tabular ${occupied >= BOXES_PER_POSITION ? "font-semibold text-hold" : "font-normal text-ink-3"}`}
                  >
                    {occupied} de {BOXES_PER_POSITION} cajas ocupadas
                  </span>
                )}
              </span>
            </label>
          )}
          <label className={label}>
            Fecha en que se añadió al rack
            <input
              type="date"
              max={today}
              value={form.addedOn}
              onChange={(e) => set({ addedOn: e.target.value })}
              className={`${input} tabular`}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>
              Shop order (número)
              {/* only the 4 digits that change: 424____/1 */}
              <span className="flex items-center gap-1 font-mono text-sm text-ink">
                <b>{SHOP_ORDER.prefix}</b>
                <input
                  value={form.shopOrder}
                  onChange={(e) =>
                    set({
                      shopOrder: e.target.value.replace(/\D/g, "").slice(0, SHOP_ORDER.digits),
                    })
                  }
                  inputMode="numeric"
                  maxLength={SHOP_ORDER.digits}
                  placeholder="____"
                  aria-label="Shop order (4 dígitos)"
                  className={`${input} w-16 text-center font-mono font-semibold tracking-widest`}
                />
                <b>{SHOP_ORDER.suffix}</b>
              </span>
            </label>
            <label className={label}>
              Fecha de la shop order
              <input
                type="date"
                max={today}
                value={form.shopOrderDate}
                onChange={(e) => set({ shopOrderDate: e.target.value })}
                className={`${input} tabular`}
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className={label}>
              Piezas por caja
              <input
                type="number"
                inputMode="numeric"
                min={1}
                value={form.pieces}
                onChange={(e) => set({ pieces: e.target.value.replace(/\D/g, "") })}
                className={`${input} tabular w-24`}
              />
            </label>
            {!editing && (
              <label className={label}>
                Cajas iguales a guardar
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.copies}
                  onChange={(e) => set({ copies: e.target.valueAsNumber || 1 })}
                  className={`${input} tabular w-24`}
                />
              </label>
            )}
          </div>
          <p className="text-xs text-ink-3">
            Solo tipo, rack y lado son obligatorios. Lo que no se sepa se deja vacío y la caja queda
            marcada como <b className="text-warn">incompleta</b>. La shop order es opcional por
            ahora (no la marca incompleta).
          </p>
          {willMiss.length > 0 && (
            <Banner tone="warning" compact>
              <b>Se guardará INCOMPLETA</b> · falta: {willMiss.join(", ")}
            </Banner>
          )}
          {errors.length > 0 && (
            <Banner tone="critical" compact>
              <ul className="list-disc pl-4">
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Banner>
          )}
          {message && (
            <Banner tone="success" compact icon={CircleCheck}>
              <span className="font-semibold">{message.replace(/^✓ /, "")}</span>
            </Banner>
          )}
          <button type="button" disabled={busy} onClick={save} className={`${btnPrimary} py-2`}>
            <Save size={16} aria-hidden />
            {busy
              ? "Guardando…"
              : editing
                ? `Guardar cambios de la caja #${editing}`
                : `Guardar ${form.copies > 1 ? `${form.copies} cajas` : "caja"}`}
          </button>
        </Panel>

        <section className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-4 gap-2 xl:grid-cols-7">
            {racks.map((r) => {
              const s = summarize(r, boxes);
              return (
                <div
                  key={r.name}
                  className="rounded-card border border-line bg-panel px-2.5 py-2 shadow-card"
                >
                  <p className="flex items-baseline justify-between">
                    <b className="font-mono text-base">{r.name}</b>
                    <span className="tabular text-lg font-bold">
                      {Math.round((s.total / s.capacity) * 100)} %
                    </span>
                  </p>
                  <Occupancy used={s.total} capacity={s.capacity} />
                  <p className="tabular text-[11px] leading-snug text-ink-3">
                    {s.total} de {s.capacity} cajas ·{" "}
                    {s.bySide.map((x) => `${x.side} ${x.total}/${x.capacity}`).join(" · ")} · FG{" "}
                    {s.fg} · WIP {s.wip}
                  </p>
                  {s.incomplete > 0 && (
                    <Badge tone="warning" className="mt-1">
                      <TriangleAlert size={12} aria-hidden />
                      {s.incomplete} incompletas
                    </Badge>
                  )}
                </div>
              );
            })}
            {areas.map((r) => {
              const mine = boxes.filter((b) => b.rack === r.name);
              const z = zoneOf(r.name, r.name);
              const wrong = mine.filter((b) => misplaced(b)).length;
              return (
                <div
                  key={r.name}
                  className="rounded-card border border-l-[3px] border-line bg-panel px-2.5 py-2 shadow-card"
                  // the zone's legend color marks the area (data, not decoration)
                  style={{ borderLeftColor: z?.color ?? UI.textSecondary }}
                >
                  <p className="flex items-baseline justify-between">
                    <b className="font-mono text-base">{r.name}</b>
                    <span className="tabular text-lg font-bold">{mine.length}</span>
                  </p>
                  <p className="tabular text-[11px] leading-snug text-ink-3">
                    {z?.label ?? "función sin definir"} · FG{" "}
                    {mine.filter((b) => b.kind === "FG").length} · WIP{" "}
                    {mine.filter((b) => b.kind === "WIP").length} · capacidad sin definir
                  </p>
                  {wrong > 0 && (
                    <Badge tone="warning" className="mt-1">
                      <TriangleAlert size={12} aria-hidden />
                      {wrong} fuera de zona
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>

          <Panel
            title={
              <>
                Cajas en el almacén{" "}
                <span className="tabular font-normal text-ink-3">
                  ({filtering ? `${filtered.length} de ${boxes.length}` : boxes.length})
                </span>
              </>
            }
            bodyClassName="flex flex-col"
          >
            <div className="flex flex-wrap items-end gap-2 border-b border-line px-3 pb-2.5">
              <label className={label}>
                Tipo
                <select
                  value={filter.kind}
                  onChange={(e) => setFilterTo({ kind: e.target.value as BoxFilter["kind"] })}
                  className={input}
                >
                  <option value="">Todos</option>
                  <option value="FG">FG</option>
                  <option value="WIP">WIP</option>
                </select>
              </label>
              <label className={label}>
                Rack
                <select
                  value={filter.rack}
                  onChange={(e) => setFilterTo({ rack: e.target.value, side: "" })}
                  className={input}
                >
                  <option value="">Todos</option>
                  {places.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Lado
                <select
                  value={filter.side}
                  onChange={(e) => setFilterTo({ side: e.target.value })}
                  className={input}
                >
                  <option value="">Todos</option>
                  {(filter.rack
                    ? (places.find((r) => r.name === filter.rack)?.sides ?? [])
                    : racks.flatMap((r) => r.sides)
                  ).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className={label}>
                Datos
                <select
                  value={filter.data}
                  onChange={(e) => setFilterTo({ data: e.target.value as BoxFilter["data"] })}
                  className={input}
                >
                  <option value="">Todas</option>
                  <option value="complete">Completas</option>
                  <option value="incomplete">
                    Incompletas ({boxes.filter((b) => missingFields(b).length > 0).length})
                  </option>
                </select>
              </label>
              <label className={`${label} ml-auto`}>
                Buscar
                <span className="relative">
                  <Search
                    size={14}
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-ink-3"
                  />
                  <input
                    value={filter.text}
                    onChange={(e) => setFilterTo({ text: e.target.value })}
                    placeholder="Pieza, posición, shop order…"
                    className={`${input} w-56 pl-7`}
                  />
                </span>
              </label>
              {filtering && (
                <button type="button" onClick={() => setFilterTo(NO_FILTER)} className={btnSecondary}>
                  <FilterX size={14} aria-hidden />
                  Quitar filtros
                </button>
              )}
            </div>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.thNum}>#</th>
                  <th className={table.th}>Tipo</th>
                  <th className={table.th}>Datos</th>
                  <th className={table.th}>Pieza</th>
                  <th className={table.th}>Paso (WIP)</th>
                  <th className={table.th}>Rack</th>
                  <th className={table.th}>Posición</th>
                  <th className={table.thNum}>Piezas</th>
                  <th className={table.th}>Añadida</th>
                  <th className={table.th}>Shop order</th>
                  <th className={table.th}>Fecha SO</th>
                  <th className={table.th}>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.rows.map((b) => (
                  <tr
                    key={b.id}
                    className={`${table.tr} ${b.id === editing ? "bg-warn-bg hover:bg-warn-bg" : ""}`}
                  >
                    <td className={`${table.tdNum} text-ink-3`}>{b.id}</td>
                    <td className={`${table.td} font-semibold`}>{b.kind}</td>
                    <td className={table.td}>
                      {missingFields(b).length > 0 ? (
                        <Badge tone="warning" title={`Falta: ${missingFields(b).join(", ")}`}>
                          Incompleta
                        </Badge>
                      ) : (
                        <Badge tone="success">Completa</Badge>
                      )}
                    </td>
                    <td
                      className={`${table.td} ${table.mono} ${b.partNumber ? "font-semibold" : "text-warn"}`}
                    >
                      {b.partNumber ?? UNKNOWN_PART}
                    </td>
                    <td
                      className={`${table.td} ${b.kind === "WIP" && !b.wipStepCode ? "text-warn" : ""}`}
                    >
                      {b.kind === "WIP"
                        ? b.wipStepCode
                          ? `${b.wipStepSeq ? `${b.wipStepSeq}. ` : ""}${b.wipStepCode}`
                          : "no se sabe"
                        : "—"}
                    </td>
                    <td className={`${table.td} whitespace-nowrap`}>
                      <span className={table.mono}>{b.rack}</span>
                      {misplaced(b) && (
                        <Badge tone="warning" title={misplaced(b)!} className="ml-1">
                          <TriangleAlert size={11} aria-hidden />
                          zona
                        </Badge>
                      )}
                    </td>
                    <td className={`${table.td} ${table.mono} font-semibold`}>
                      {isArea(b.rack) ? "—" : `${b.side}${b.position ?? ""}`}
                    </td>
                    <td className={`${table.tdNum} ${b.pieces ? "" : "text-warn"}`}>
                      {b.pieces ?? "—"}
                    </td>
                    <td className={`${table.td} ${table.mono} tabular`}>{b.addedOn ?? "—"}</td>
                    <td className={`${table.td} ${table.mono}`}>{b.shopOrder ?? "—"}</td>
                    <td className={`${table.td} ${table.mono} tabular`}>{b.shopOrderDate ?? "—"}</td>
                    <td className={table.td}>
                      <span className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(b)}
                          className={rowBtn}
                          title={`Editar la caja #${b.id}`}
                        >
                          <Pencil size={12} aria-hidden />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(b)}
                          className={`${rowBtn} text-hold hover:border-hold/40 hover:bg-hold-bg`}
                          title={`Borrar la caja #${b.id}`}
                        >
                          <Trash2 size={12} aria-hidden />
                          Borrar
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
                {shown.rows.length === 0 && (
                  <tr>
                    <td colSpan={12} className="px-2 py-3 text-center text-ink-3">
                      {boxes.length ? "Nada coincide con los filtros." : "Todavía no hay cajas."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {shown.pages > 1 && (
              <Pager page={shown.page} pages={shown.pages} onPage={setPage}>
                {shown.from}–{shown.to} de {filtered.length}
              </Pager>
            )}
          </Panel>
        </section>
      </div>
    </div>
  );
}

/** Small bordered button for row actions (Editar / Borrar). */
const rowBtn =
  "inline-flex items-center gap-1 rounded-control border border-line bg-panel px-1.5 py-0.5 text-[11px] font-semibold transition-colors duration-150 hover:bg-hover";

/** Page buttons under the box list: first, previous, the pages around the current one, next, last. */
function Pager({
  page,
  pages,
  onPage,
  children,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
  children: ReactNode;
}) {
  const near = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (p) => Math.abs(p - page) <= 2,
  );
  const btn =
    "tabular min-w-7 rounded-control border border-line bg-panel px-1.5 py-0.5 font-semibold transition-colors duration-150 hover:bg-hover disabled:opacity-40 disabled:hover:bg-panel";
  return (
    <nav className="flex items-center gap-1 border-t border-line px-3 py-2 text-xs">
      <span className="tabular mr-auto text-ink-3">{children}</span>
      <button
        type="button"
        className={btn}
        disabled={page === 1}
        onClick={() => onPage(1)}
        aria-label="Primera página"
      >
        «
      </button>
      <button
        type="button"
        className={btn}
        disabled={page === 1}
        onClick={() => onPage(page - 1)}
        aria-label="Página anterior"
      >
        ‹
      </button>
      {near.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onPage(p)}
          aria-current={p === page ? "page" : undefined}
          className={`${btn} ${p === page ? "border-brand bg-brand text-brand-ink hover:bg-brand-dark" : ""}`}
        >
          {p}
        </button>
      ))}
      <button
        type="button"
        className={btn}
        disabled={page === pages}
        onClick={() => onPage(page + 1)}
        aria-label="Página siguiente"
      >
        ›
      </button>
      <button
        type="button"
        className={btn}
        disabled={page === pages}
        onClick={() => onPage(pages)}
        aria-label="Última página"
      >
        »
      </button>
    </nav>
  );
}

/** The zone's legend color and name. */
function ZoneTag({ zone }: { zone: Zone | null }) {
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-ink">
      <span
        aria-hidden
        className="inline-block size-2.5 rounded-[2px]"
        style={{ background: zone?.color ?? UI.textSecondary }}
      />
      {zone?.label ?? "función sin definir"}
    </span>
  );
}

/** Occupancy bar: boxes in the rack against what it holds when full. */
export function Occupancy({ used, capacity }: { used: number; capacity: number }) {
  const pct = capacity ? Math.min(100, (used / capacity) * 100) : 0;
  return (
    <div className="my-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}
