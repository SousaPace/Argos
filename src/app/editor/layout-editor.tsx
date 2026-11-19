"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BARRIERS,
  BUILDING_DEFAULTS,
  ZEBRA,
  emptyLayout,
  MAIN_LABEL,
  getLabel,
  growLayout,
  isLayout,
  labelStyle,
  patchLabel,
  type LabelStyle,
  type LabelView,
  newId,
  seedFromCurrentMap,
  type Item,
  type Layout,
  type Path,
  type PathKind,
  type Piece,
  type Rotation,
} from "@/editor/layout";
import {
  BuildingName,
  ItemView,
  LayoutPatterns,
  PathView,
  aabb,
  labelBox,
  type Box,
} from "@/editor/render";

type Mode = "select" | PathKind;
type Selection = { kind: "item" | "path"; id: string } | null;
type Pt = { x: number; y: number };
type Drag =
  | { kind: "move"; start: Pt; origs: Item[] }
  | { kind: "label"; id: string; key: string; start: Pt; orig: Item }
  | { kind: "marquee"; start: Pt }
  | { kind: "resize"; id: string; fixed: Pt; orig: Item; keepAspect: boolean }
  | { kind: "pan"; startClient: Pt; origView: View }
  | { kind: "vertex"; id: string; index: number }
  | { kind: "movePath"; id: string; start: Pt; orig: Path };
type View = { x: number; y: number; scale: number };

const DRAFT_KEY = "irl-layout-draft";
const ZEBRA_PIECE: Piece = {
  id: ZEBRA,
  label: "Paso de cebra",
  kind: "area",
  src: "",
  w: 32,
  h: 28,
  origin: null,
};

/** Item that covers a box (inverse of aabb). */
function fromBox(orig: Item, b: Box): Item {
  const turned = orig.rot === 90 || orig.rot === 270;
  const bw = b.x1 - b.x0;
  const bh = b.y1 - b.y0;
  const w = turned ? bh : bw;
  const h = turned ? bw : bh;
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  return { ...orig, x: cx - w / 2, y: cy - h / 2, w, h };
}

const storage = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private window / blocked storage: the draft is only a convenience */
    }
  },
};

export function LayoutEditor() {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [layout, setLayout] = useState<Layout>(emptyLayout);
  const [history, setHistory] = useState<Layout[]>([]);
  const [selection, setOne] = useState<Selection>(null);
  // several pieces selected at once (Shift+click / Shift+drag on the floor); empty = see `selection`
  const [group, setGroup] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const setSelection = useCallback((s: Selection) => (setGroup([]), setOne(s)), []);
  const [mode, setMode] = useState<Mode>("select");
  const [draft, setDraft] = useState<Pt[]>([]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [view, setView] = useState<View>({ x: -50, y: -50, scale: 1 });
  const [status, setStatus] = useState("Cargando…");
  const [filter, setFilter] = useState("");
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [size, setSize] = useState({ w: 1200, h: 800 });

  const pieceById = useMemo(() => {
    const m = new Map(pieces.map((p) => [p.id, p]));
    m.set(ZEBRA, ZEBRA_PIECE);
    return m;
  }, [pieces]);
  const snap = useCallback((v: number) => Math.round(v / layout.grid) * layout.grid, [layout.grid]);

  // ---- loading: palette, then the official layout, offering the local draft if there is one
  useEffect(() => {
    (async () => {
      const ps = (await (await fetch("/editor/pieces/manifest.json")).json()) as Piece[];
      setPieces(ps);
      const res = await fetch("/api/layout", { cache: "no-store" });
      const official: unknown = res.ok ? await res.json() : null;
      const draftText = storage.get(DRAFT_KEY);
      const local: unknown = draftText ? JSON.parse(draftText) : null;
      if (
        isLayout(local) &&
        confirm("Hay un borrador sin guardar en este navegador. ¿Recuperarlo?")
      ) {
        setLayout(local);
        setStatus("Borrador recuperado (no está guardado como oficial).");
      } else if (isLayout(official)) {
        setLayout(official);
        setStatus(`Plano oficial guardado el ${official.savedAt ?? "—"}.`);
      } else {
        setLayout(seedFromCurrentMap(ps));
        setStatus("Sin plano oficial todavía: se cargó el mapa actual como punto de partida.");
      }
    })().catch((e) => setStatus(`Error al cargar: ${e}`));
  }, []);

  useEffect(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- every change: undo history + local draft
  const commit = useCallback((next: Layout | ((l: Layout) => Layout)) => {
    setLayout((cur) => {
      const value = typeof next === "function" ? next(cur) : next;
      setHistory((h) => [...h.slice(-99), cur]);
      storage.set(DRAFT_KEY, JSON.stringify(value));
      return value;
    });
  }, []);
  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length) return h;
      const prev = h[h.length - 1];
      setLayout(prev);
      storage.set(DRAFT_KEY, JSON.stringify(prev));
      return h.slice(0, -1);
    });
  }, []);

  const updateItem = (id: string, f: (i: Item) => Item) =>
    commit((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? f(i) : i)) }));
  const selItem =
    selection?.kind === "item" ? layout.items.find((i) => i.id === selection.id) : undefined;
  const selPath =
    selection?.kind === "path" ? layout.paths.find((p) => p.id === selection.id) : undefined;
  const selectedIds = useMemo(
    () => (group.length ? group : selection?.kind === "item" ? [selection.id] : []),
    [group, selection],
  );
  const selectGroup = useCallback((ids: string[]) => {
    setGroup(ids.length > 1 ? ids : []);
    setOne(ids.length === 1 ? { kind: "item", id: ids[0] } : null);
  }, []);

  const removeSelection = useCallback(() => {
    if (selectedIds.length) {
      const gone = new Set(selectedIds);
      commit((l) => ({ ...l, items: l.items.filter((i) => !gone.has(i.id)) }));
    } else if (selection?.kind === "path") {
      commit((l) => ({ ...l, paths: l.paths.filter((p) => p.id !== selection.id) }));
    }
    setSelection(null);
  }, [selection, selectedIds, commit, setSelection]);

  const duplicate = useCallback(() => {
    if (selection?.kind === "path") {
      const src = layout.paths.find((p) => p.id === selection.id);
      if (!src) return;
      const off = layout.grid * 2;
      const copy = {
        ...src,
        id: newId("p"),
        points: src.points.map((q) => ({ x: q.x + off, y: q.y + off })),
      };
      commit((l) => ({ ...l, paths: [...l.paths, copy] }));
      setSelection({ kind: "path", id: copy.id });
      return;
    }
    const ids = new Set(selectedIds);
    const copies = layout.items
      .filter((i) => ids.has(i.id))
      .map((src) => ({
        ...src,
        id: newId("it"),
        x: src.x + layout.grid * 2,
        y: src.y + layout.grid * 2,
      }));
    if (!copies.length) return;
    commit((l) => ({ ...l, items: [...l.items, ...copies] }));
    selectGroup(copies.map((c) => c.id));
  }, [selection, selectedIds, layout, commit, selectGroup, setSelection]);

  const rotate = useCallback(
    (by: 90 | -90) => {
      const ids = new Set(selectedIds);
      commit((l) => ({
        ...l,
        items: l.items.map((i) =>
          ids.has(i.id) ? { ...i, rot: ((((i.rot + by) % 360) + 360) % 360) as Rotation } : i,
        ),
      }));
    },
    [selectedIds, commit],
  );

  const finishDraft = useCallback(() => {
    // a double click adds the last point twice: drop repeated consecutive points
    const points = draft.filter((q, k) => !k || q.x !== draft[k - 1].x || q.y !== draft[k - 1].y);
    // a building closed by clicking its first point again does not need that point twice
    if (mode === "building" && points.length > 3) {
      const [a, z] = [points[0], points[points.length - 1]];
      if (a.x === z.x && a.y === z.y) points.pop();
    }
    if (mode !== "select" && points.length >= (mode === "building" ? 3 : 2)) {
      const path: Path =
        mode === "building"
          ? { id: newId("p"), kind: mode, points, ...BUILDING_DEFAULTS, name: "" }
          : { id: newId("p"), kind: mode, points };
      commit((l) => ({ ...l, paths: [...l.paths, path] }));
      setSelection({ kind: "path", id: path.id });
    }
    setDraft([]);
  }, [mode, draft, commit, setSelection]);

  // ---- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")
        return (e.preventDefault(), undo());
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d")
        return (e.preventDefault(), duplicate());
      if (e.key === "Delete" || e.key === "Backspace") return removeSelection();
      if (e.key === "Escape") return (setDraft([]), setSelection(null));
      if (e.key === "Enter") return finishDraft();
      if (e.key.toLowerCase() === "r" && selectedIds.length) return rotate(e.shiftKey ? -90 : 90);
      if (e.key.toLowerCase() === "v") return setMode("select");
      if (e.key.toLowerCase() === "f") return setMode("forklift");
      if (e.key.toLowerCase() === "w") return setMode("walk");
      if (e.key.toLowerCase() === "g") return setMode("gray");
      if (e.key.toLowerCase() === "y") return setMode("yellow");
      if (e.key.toLowerCase() === "p") return setMode("wall");
      if (e.key.toLowerCase() === "m") return setMode("fence");
      if (e.key.toLowerCase() === "e") return setMode("building");
      if (e.key.toLowerCase() === "b") return setMode("railing");
      const arrows: Record<string, Pt> = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      };
      const d = arrows[e.key];
      if (d && selectedIds.length) {
        e.preventDefault();
        const ids = new Set(selectedIds);
        commit((l) => ({
          ...l,
          items: l.items.map((i) =>
            ids.has(i.id) ? { ...i, x: i.x + d.x * layout.grid, y: i.y + d.y * layout.grid } : i,
          ),
        }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undo, duplicate, removeSelection, finishDraft, rotate, selectedIds, layout.grid]);

  // ---- pointer
  const toWorld = (clientX: number, clientY: number): Pt => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const pathPoint = (p: Pt, free: boolean): Pt => {
    const s = { x: snap(p.x), y: snap(p.y) };
    const last = draft.at(-1);
    if (!last || free) return s;
    // straight aisles by default: lock to horizontal or vertical (Alt = free angle)
    return Math.abs(s.x - last.x) >= Math.abs(s.y - last.y)
      ? { x: s.x, y: last.y }
      : { x: last.x, y: s.y };
  };

  const addDraftPoint = (w: Pt, free: boolean) => {
    const first = draft[0];
    // building: clicking near its first point closes the shape
    if (
      mode === "building" &&
      draft.length >= 3 &&
      Math.hypot(w.x - first.x, w.y - first.y) < 14 / view.scale
    )
      return finishDraft();
    setDraft((d) => [...d, pathPoint(w, free)]);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const target = e.target as Element;
    const w = toWorld(e.clientX, e.clientY);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (
      e.button === 1 ||
      (e.button === 0 && target === svgRef.current) ||
      target.getAttribute("data-floor")
    ) {
      if (mode !== "select" && e.button === 0) {
        addDraftPoint(w, e.altKey);
        return;
      }
      if (e.button === 0 && e.shiftKey) {
        // Shift+drag on the floor: select every piece the box touches
        drag.current = { kind: "marquee", start: w };
        setMarquee({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
        return;
      }
      setSelection(null);
      drag.current = { kind: "pan", startClient: { x: e.clientX, y: e.clientY }, origView: view };
      return;
    }
    if (mode !== "select") {
      addDraftPoint(w, e.altKey);
      return;
    }
    const labelOf = target.closest("[data-label]")?.getAttribute("data-label");
    if (labelOf && !e.shiftKey) {
      const [id, key] = labelOf.split("|");
      const it = layout.items.find((i) => i.id === id)!;
      setSelection({ kind: "item", id });
      setHistory((h) => [...h.slice(-99), layout]);
      drag.current = { kind: "label", id, key, start: w, orig: it };
      return;
    }
    const handle = target.getAttribute("data-handle");
    const itemId = target.closest("[data-item]")?.getAttribute("data-item");
    const pathId = target.closest("[data-path]")?.getAttribute("data-path");
    const vertex = target.getAttribute("data-vertex");
    if (handle && selItem) {
      const b = aabb(selItem);
      const fixed = {
        x: handle.includes("w") ? b.x1 : b.x0,
        y: handle.includes("n") ? b.y1 : b.y0,
      };
      setHistory((h) => [...h.slice(-99), layout]);
      drag.current = {
        kind: "resize",
        id: selItem.id,
        fixed,
        orig: selItem,
        keepAspect: e.shiftKey,
      };
    } else if (vertex !== null && selPath) {
      setHistory((h) => [...h.slice(-99), layout]);
      drag.current = { kind: "vertex", id: selPath.id, index: Number(vertex) };
    } else if (itemId && e.shiftKey) {
      // Shift+click: add the piece to the selection, or take it out
      selectGroup(
        selectedIds.includes(itemId)
          ? selectedIds.filter((x) => x !== itemId)
          : [...selectedIds, itemId],
      );
    } else if (itemId) {
      // dragging a piece of the selection moves them all; any other piece starts a new selection
      const ids = selectedIds.includes(itemId) ? selectedIds : [itemId];
      if (!selectedIds.includes(itemId)) setSelection({ kind: "item", id: itemId });
      setHistory((h) => [...h.slice(-99), layout]);
      drag.current = {
        kind: "move",
        start: w,
        origs: layout.items.filter((i) => ids.includes(i.id)),
      };
    } else if (pathId) {
      const p = layout.paths.find((x) => x.id === pathId)!;
      setSelection({ kind: "path", id: pathId });
      setHistory((h) => [...h.slice(-99), layout]);
      drag.current = { kind: "movePath", id: pathId, start: w, orig: p };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    setCursor(mode === "select" ? null : pathPoint(w, e.altKey));
    const d = drag.current;
    if (!d) return;
    const set = (f: (l: Layout) => Layout) => setLayout(f); // live preview; history pushed at start
    if (d.kind === "pan") {
      const k = 1 / view.scale;
      setView({
        ...d.origView,
        x: d.origView.x - (e.clientX - d.startClient.x) * k,
        y: d.origView.y - (e.clientY - d.startClient.y) * k,
      });
    } else if (d.kind === "move") {
      // snap the first piece to the grid; the others keep their distance to it
      const b = aabb(d.origs[0]);
      const nx = snap(b.x0 + w.x - d.start.x) - b.x0;
      const ny = snap(b.y0 + w.y - d.start.y) - b.y0;
      const origs = new Map(d.origs.map((o) => [o.id, o]));
      set((l) => ({
        ...l,
        items: l.items.map((i) => {
          const o = origs.get(i.id);
          return o ? { ...o, x: o.x + nx, y: o.y + ny } : i;
        }),
      }));
    } else if (d.kind === "marquee") {
      setMarquee({
        x0: Math.min(d.start.x, w.x),
        y0: Math.min(d.start.y, w.y),
        x1: Math.max(d.start.x, w.x),
        y1: Math.max(d.start.y, w.y),
      });
    } else if (d.kind === "resize") {
      let px = snap(w.x);
      let py = snap(w.y);
      const ob = aabb(d.orig);
      if (d.keepAspect || e.shiftKey) {
        const ratio = (ob.x1 - ob.x0) / (ob.y1 - ob.y0);
        const dw = Math.abs(px - d.fixed.x);
        const dh = Math.abs(py - d.fixed.y);
        if (dw / ratio > dh) py = d.fixed.y + Math.sign(py - d.fixed.y || 1) * (dw / ratio);
        else px = d.fixed.x + Math.sign(px - d.fixed.x || 1) * dh * ratio;
      }
      const box: Box = {
        x0: Math.min(px, d.fixed.x),
        y0: Math.min(py, d.fixed.y),
        x1: Math.max(px, d.fixed.x),
        y1: Math.max(py, d.fixed.y),
      };
      if (box.x1 - box.x0 < layout.grid || box.y1 - box.y0 < layout.grid) return;
      set((l) => ({ ...l, items: l.items.map((i) => (i.id === d.id ? fromBox(d.orig, box) : i)) }));
    } else if (d.kind === "vertex") {
      set((l) => ({
        ...l,
        paths: l.paths.map((p) =>
          p.id === d.id
            ? {
                ...p,
                points: p.points.map((q, k) =>
                  k === d.index ? { x: snap(w.x), y: snap(w.y) } : q,
                ),
              }
            : p,
        ),
      }));
    } else if (d.kind === "label") {
      const o = getLabel(d.orig, d.key)!.style;
      const dx = Math.round(o.dx + w.x - d.start.x);
      const dy = Math.round(o.dy + w.y - d.start.y);
      set((l) => ({
        ...l,
        items: l.items.map((i) =>
          i.id === d.id ? patchLabel(d.orig, d.key, { style: { dx, dy } }) : i,
        ),
      }));
    } else if (d.kind === "movePath") {
      const dx = snap(w.x - d.start.x);
      const dy = snap(w.y - d.start.y);
      set((l) => ({
        ...l,
        paths: l.paths.map((p) =>
          p.id === d.id
            ? {
                ...p,
                points: d.orig.points.map((q) => ({ x: q.x + dx, y: q.y + dy })),
              }
            : p,
        ),
      }));
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      if (!m) return;
      const hit = layout.items
        .filter((i) => {
          const b = aabb(i);
          return b.x0 < m.x1 && b.x1 > m.x0 && b.y0 < m.y1 && b.y1 > m.y0;
        })
        .map((i) => i.id);
      selectGroup([...new Set([...selectedIds, ...hit])]);
      return;
    }
    if (d && d.kind !== "pan") storage.set(DRAFT_KEY, JSON.stringify(layout));
  };

  const onWheel = (e: React.WheelEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    const scale = Math.min(6, Math.max(0.15, view.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    // zoom around the cursor
    setView({
      scale,
      x: w.x - (w.x - view.x) * (view.scale / scale),
      y: w.y - (w.y - view.y) * (view.scale / scale),
    });
  };

  // ---- palette
  const addPiece = (p: Piece, at?: Pt) => {
    const c = at ?? { x: view.x + size.w / view.scale / 2, y: view.y + size.h / view.scale / 2 };
    const item: Item = {
      id: newId("it"),
      piece: p.id,
      x: snap(c.x - p.w / 2),
      y: snap(c.y - p.h / 2),
      w: p.w,
      h: p.h,
      rot: 0,
      label: p.kind === "machine" ? "DCM ?" : "",
    };
    commit((l) => ({ ...l, items: [...l.items, item] }));
    setSelection({ kind: "item", id: item.id });
    setMode("select");
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const p = pieceById.get(e.dataTransfer.getData("text/piece"));
    if (p) addPiece(p, toWorld(e.clientX, e.clientY));
  };

  // ---- save / load
  const save = async () => {
    const res = await fetch("/api/layout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(layout),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setStatus(
        `✓ Guardado como plano oficial: ${body.items} piezas, ${body.paths} caminos (${body.savedAt}).`,
      );
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
    } else {
      setStatus(`✗ No se guardó: ${body.error ?? res.status}`);
    }
  };
  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(layout, null, 1)], { type: "application/json" }),
    );
    a.download = `plano-planta-${new Date().toISOString().slice(0, 16).replace(":", "")}.json`;
    a.click();
  };
  const importJson = (file: File) =>
    file.text().then((t) => {
      const v: unknown = JSON.parse(t);
      if (!isLayout(v)) return setStatus("✗ El archivo no es un plano válido.");
      commit(v);
      setStatus(`Importado ${file.name} (no está guardado como oficial).`);
    });

  // ---- render
  const vb = `${view.x} ${view.y} ${size.w / view.scale} ${size.h / view.scale}`;
  const sortedItems = layout.items;
  const shown = pieces.filter((p) => p.label.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="grid h-dvh grid-cols-[15rem_1fr_17rem] grid-rows-[auto_1fr] bg-canvas text-sm">
      {/* top bar */}
      <header className="col-span-3 flex flex-wrap items-center gap-2 border-b-2 border-ink bg-panel px-2 py-1">
        <b>Editor de plano (temporal)</b>
        <Link href="/" className="text-xs underline">
          ← mapa
        </Link>
        <span className="mx-1 h-5 w-px bg-line" />
        {(
          [
            ["select", "Seleccionar (V)"],
            ["forklift", "Pasillo montacargas (F) · azul"],
            ["walk", "Camino peatonal (W) · verde"],
            ["gray", "Camino gris (G)"],
            ["yellow", "Línea amarilla (Y)"],
            ["wall", "Pared (P)"],
            ["fence", "Malla ciclónica (M)"],
            ["railing", "Barandal (B)"],
            ["building", "Edificio (E)"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => (setMode(m), setDraft([]))}
            className={`rounded border px-2 py-0.5 ${mode === m ? "border-ink bg-ink text-white" : "border-line bg-panel"}`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => addPiece(ZEBRA_PIECE)}
          className="rounded border border-line px-2 py-0.5"
        >
          + Paso de cebra
        </button>
        <label className="flex items-center gap-1 text-xs">
          Cuadrícula
          <select
            value={layout.grid}
            onChange={(e) => commit((l) => ({ ...l, grid: Number(e.target.value) }))}
            className="rounded border border-line"
          >
            {[5, 10, 20, 50].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={undo}
          disabled={!history.length}
          className="rounded border border-line px-2 py-0.5 disabled:opacity-40"
        >
          Deshacer (Ctrl+Z)
        </button>
        <span className="mx-1 h-5 w-px bg-line" />
        <button
          type="button"
          onClick={() =>
            confirm("¿Reemplazar todo con el mapa actual?") && commit(seedFromCurrentMap(pieces))
          }
          className="rounded border border-line px-2 py-0.5"
        >
          Cargar mapa actual
        </button>
        <button
          type="button"
          onClick={() =>
            confirm("¿Empezar con el plano vacío?") &&
            commit({ ...emptyLayout(), grid: layout.grid })
          }
          className="rounded border border-line px-2 py-0.5"
        >
          Vaciar
        </button>
        <button
          type="button"
          onClick={exportJson}
          className="rounded border border-line px-2 py-0.5"
        >
          Exportar JSON
        </button>
        <label className="cursor-pointer rounded border border-line px-2 py-0.5">
          Importar JSON
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])}
          />
        </label>
        <button
          type="button"
          onClick={save}
          className="ml-auto rounded border-2 border-ink bg-ok px-3 py-0.5 font-bold text-white"
        >
          Guardar como plano oficial
        </button>
        <p className="w-full truncate text-xs text-ink-3">
          {status} · Rueda = zoom · arrastrar el fondo = mover vista · R = rotar · Supr = borrar ·
          Ctrl+D = duplicar · flechas = mover · esquinas = cambiar tamaño (Shift = proporcional) ·
          caminos: clic por punto, Enter o doble clic para terminar, Alt = ángulo libre, Esc =
          cancelar
        </p>
      </header>

      {/* palette */}
      <aside className="min-h-0 overflow-y-auto border-r-2 border-ink bg-panel p-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Buscar pieza…"
          className="mb-2 w-full rounded border border-line px-2 py-1"
        />
        <p className="mb-1 text-xs text-ink-3">
          Arrastra al lienzo o haz clic para agregar al centro.
        </p>
        <ul className="grid grid-cols-2 gap-1">
          {shown.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/piece", p.id)}
                onClick={() => addPiece(p)}
                title={`${p.label} · ${p.w}×${p.h}`}
                className="flex w-full flex-col items-center rounded border border-line p-1 hover:bg-canvas"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt="" className="h-14 w-full object-contain" draggable={false} />
                <span className="w-full truncate text-center text-[0.65rem]">{p.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* canvas */}
      <main
        className="relative min-h-0 overflow-hidden"
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
      >
        <svg
          ref={svgRef}
          viewBox={vb}
          className={`h-full w-full touch-none select-none ${mode === "select" ? "" : "cursor-crosshair"}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onWheel={onWheel}
          onDoubleClick={finishDraft}
          onContextMenu={(e) => (e.preventDefault(), finishDraft())}
        >
          <defs>
            <pattern
              id="g-minor"
              width={layout.grid}
              height={layout.grid}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M${layout.grid} 0H0V${layout.grid}`}
                fill="none"
                stroke="#45433e"
                strokeWidth={0.6}
              />
            </pattern>
            <pattern
              id="g-major"
              width={layout.grid * 10}
              height={layout.grid * 10}
              patternUnits="userSpaceOnUse"
            >
              <rect width={layout.grid * 10} height={layout.grid * 10} fill="url(#g-minor)" />
              <path
                d={`M${layout.grid * 10} 0H0V${layout.grid * 10}`}
                fill="none"
                stroke="#5c5a54"
                strokeWidth={1.2}
              />
            </pattern>
            <LayoutPatterns />
          </defs>
          <rect
            data-floor="1"
            x={0}
            y={0}
            width={layout.width}
            height={layout.height}
            fill="#383632"
          />
          <rect
            data-floor="1"
            x={0}
            y={0}
            width={layout.width}
            height={layout.height}
            fill="url(#g-major)"
          />

          {/* buildings on the floor, under everything else */}
          {layout.paths
            .filter((p) => p.kind === "building" && !p.above)
            .map((p) => (
              <PathView
                key={p.id}
                p={p}
                selected={selection?.kind === "path" && selection.id === p.id}
              />
            ))}
          {/* floor bands under the pieces */}
          {layout.paths
            .filter((p) => !BARRIERS.includes(p.kind) && p.kind !== "building")
            .map((p) => (
              <PathView
                key={p.id}
                p={p}
                selected={selection?.kind === "path" && selection.id === p.id}
              />
            ))}
          {draft.length > 0 && cursor && mode !== "select" && (
            <PathView p={{ id: "draft", kind: mode, points: [...draft, cursor] }} selected draft />
          )}
          {mode === "building" && draft.length >= 3 && (
            // click here to close the shape
            <circle
              cx={draft[0].x}
              cy={draft[0].y}
              r={10 / view.scale}
              fill="#38bdf8"
              stroke="#ffffff"
              strokeWidth={2 / view.scale}
              pointerEvents="none"
            />
          )}

          {sortedItems.map((i) => (
            <ItemView
              key={i.id}
              i={i}
              piece={pieceById.get(i.piece)}
              selected={selectedIds.includes(i.id)}
            />
          ))}

          {/* walls and fences over the pieces */}
          {layout.paths
            .filter((p) => BARRIERS.includes(p.kind))
            .map((p) => (
              <PathView
                key={p.id}
                p={p}
                selected={selection?.kind === "path" && selection.id === p.id}
              />
            ))}

          {/* buildings drawn as a roof, over the pieces */}
          {layout.paths
            .filter((p) => p.kind === "building" && p.above)
            .map((p) => (
              <PathView
                key={p.id}
                p={p}
                selected={selection?.kind === "path" && selection.id === p.id}
              />
            ))}
          {/* building names always on top, so pieces never hide them */}
          {layout.paths
            .filter((p) => p.kind === "building" && p.name)
            .map((p) => (
              <BuildingName key={p.id} p={p} />
            ))}

          {selItem && <Handles i={selItem} scale={view.scale} />}
          {marquee && (
            <rect
              x={marquee.x0}
              y={marquee.y0}
              width={marquee.x1 - marquee.x0}
              height={marquee.y1 - marquee.y0}
              fill="#38bdf8"
              fillOpacity={0.12}
              stroke="#38bdf8"
              strokeWidth={1.5 / view.scale}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}
          {selPath &&
            selPath.points.map((q, k) => (
              <circle
                key={k}
                data-vertex={k}
                cx={q.x}
                cy={q.y}
                r={7 / view.scale}
                fill="#fff"
                stroke="#0f1419"
                strokeWidth={2 / view.scale}
                className="cursor-move"
              />
            ))}
        </svg>
      </main>

      {/* inspector */}
      <aside className="min-h-0 overflow-y-auto border-l-2 border-ink bg-panel p-2">
        {group.length > 1 ? (
          <GroupInspector
            items={layout.items.filter((i) => group.includes(i.id))}
            onChangeAll={(f) =>
              commit((l) => ({
                ...l,
                items: l.items.map((i) => (group.includes(i.id) ? f(i) : i)),
              }))
            }
            onRotate={rotate}
            onDuplicate={duplicate}
            onDelete={removeSelection}
          />
        ) : selItem ? (
          <ItemInspector
            i={selItem}
            piece={pieceById.get(selItem.piece)}
            onChange={(f) => updateItem(selItem.id, f)}
            onRotate={rotate}
            onDuplicate={duplicate}
            onDelete={removeSelection}
            onOrder={(front) =>
              commit((l) => {
                const rest = l.items.filter((x) => x.id !== selItem.id);
                return { ...l, items: front ? [...rest, selItem] : [selItem, ...rest] };
              })
            }
            onStyleAll={(samePiece) =>
              commit((l) => {
                // copy the look, not the position: each label keeps where it was moved to
                const look: Partial<LabelStyle> = { ...labelStyle(selItem) };
                delete look.dx;
                delete look.dy;
                return {
                  ...l,
                  items: l.items.map((x) =>
                    !samePiece || x.piece === selItem.piece
                      ? { ...x, labelStyle: { ...x.labelStyle, ...look } }
                      : x,
                  ),
                };
              })
            }
          />
        ) : selPath?.kind === "building" ? (
          <BuildingInspector
            p={selPath}
            onChange={(f) =>
              commit((l) => ({
                ...l,
                paths: l.paths.map((p) => (p.id === selPath.id ? f(p) : p)),
              }))
            }
            onDuplicate={duplicate}
            onDelete={removeSelection}
          />
        ) : selPath ? (
          <div className="flex flex-col gap-2">
            <b>Camino</b>
            <label className="flex items-center gap-2">
              Tipo
              <select
                value={selPath.kind}
                onChange={(e) =>
                  commit((l) => ({
                    ...l,
                    paths: l.paths.map((p) =>
                      p.id === selPath.id ? { ...p, kind: e.target.value as PathKind } : p,
                    ),
                  }))
                }
                className="rounded border border-line"
              >
                <option value="forklift">Pasillo montacargas</option>
                <option value="walk">Camino peatonal</option>
                <option value="gray">Camino gris</option>
                <option value="yellow">Línea amarilla</option>
                <option value="wall">Pared</option>
                <option value="fence">Malla ciclónica</option>
                <option value="railing">Barandal amarillo</option>
              </select>
            </label>
            <p className="text-xs text-ink-3">
              {selPath.points.length} puntos. Arrastra los puntos blancos para moverlos, o el camino
              para moverlo completo.
            </p>
            <button
              type="button"
              onClick={removeSelection}
              className="rounded border border-hold px-2 py-1 text-hold"
            >
              Borrar camino (Supr)
            </button>
          </div>
        ) : (
          <div className="text-xs text-ink-3">
            <b className="text-ink">Plano</b>
            <p>
              {layout.items.length} piezas · {layout.paths.length} caminos · cuadrícula de{" "}
              {layout.grid}
            </p>
            <label className="mt-2 flex items-center gap-1">
              Ancho
              <NumberInput
                value={layout.width}
                onChange={(v) => commit((l) => ({ ...l, width: v }))}
              />
            </label>
            <label className="mt-1 flex items-center gap-1">
              Alto
              <NumberInput
                value={layout.height}
                onChange={(v) => commit((l) => ({ ...l, height: v }))}
              />
            </label>
            <GrowFloor
              step={layout.grid * 10}
              onGrow={(add) => {
                commit((l) => growLayout(l, add));
                // Keep the drawing still on screen while everything shifts.
                setView((v) => ({ ...v, x: v.x + (add.left ?? 0), y: v.y + (add.top ?? 0) }));
              }}
            />
            <p className="mt-2">Selecciona una pieza o un camino para editarlo.</p>
            <p className="mt-2">
              Unidades: pixeles del render actual (una máquina ≈ 114 × 94). Las piezas del render
              nuevo ya vienen escaladas a ese tamaño.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}

function Handles({ i, scale }: { i: Item; scale: number }) {
  const b = aabb(i);
  const r = 6 / scale;
  const corners: [string, number, number][] = [
    ["nw", b.x0, b.y0],
    ["ne", b.x1, b.y0],
    ["sw", b.x0, b.y1],
    ["se", b.x1, b.y1],
  ];
  return (
    <g>
      {corners.map(([h, x, y]) => (
        <rect
          key={h}
          data-handle={h}
          x={x - r}
          y={y - r}
          width={r * 2}
          height={r * 2}
          fill="#38bdf8"
          stroke="#0f1419"
          strokeWidth={1.5 / scale}
          className={h === "nw" || h === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"}
        />
      ))}
    </g>
  );
}

/** Adds floor on the left or top (the right and bottom grow with Ancho / Alto). */
function GrowFloor({
  step,
  onGrow,
}: {
  step: number;
  onGrow: (add: { left?: number; top?: number }) => void;
}) {
  const [amount, setAmount] = useState(step);
  return (
    <div className="mt-2 flex flex-col gap-1">
      <span>Agregar espacio (mueve todo lo dibujado)</span>
      <label className="flex items-center gap-1">
        Cuánto
        <NumberInput value={amount} onChange={(v) => setAmount(Math.max(0, v))} />
      </label>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => onGrow({ left: amount })}
          className="rounded border border-line px-2 py-1 text-ink"
        >
          ← A la izquierda
        </button>
        <button
          type="button"
          onClick={() => onGrow({ top: amount })}
          className="rounded border border-line px-2 py-1 text-ink"
        >
          ↑ Arriba
        </button>
      </div>
    </div>
  );
}

function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number"
      value={Math.round(value)}
      onChange={(e) => Number.isFinite(e.target.valueAsNumber) && onChange(e.target.valueAsNumber)}
      className="w-20 rounded border border-line px-1"
    />
  );
}

/** Any angle to −179…180 (so 270 shows as −90). */
const norm = (deg: number) => {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
};

/** Look of a label (shared by one label and by a group of pieces). */
function LabelStyleControls({
  st,
  set,
}: {
  st: LabelStyle;
  set: (patch: Partial<LabelStyle>) => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        Letra
        <input type="color" value={st.color} onChange={(e) => set({ color: e.target.value })} />
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={st.bold}
            onChange={(e) => set({ bold: e.target.checked })}
          />
          Negrita
        </label>
      </div>
      <label className="flex items-center gap-1">
        Tamaño
        <NumberInput
          value={st.size}
          onChange={(v) => set({ size: Math.min(80, Math.max(6, v)) })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-1">
        Girar
        {[-90, -15, 15, 90].map((by) => (
          <button
            key={by}
            type="button"
            onClick={() => set({ rot: norm(st.rot + by) })}
            className="rounded border border-line px-1"
          >
            {by < 0 ? "↺" : "↻"} {Math.abs(by)}°
          </button>
        ))}
        <NumberInput value={st.rot} onChange={(v) => set({ rot: norm(v) })} />°
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={st.bg !== null}
          onChange={(e) => set({ bg: e.target.checked ? "#ffffff" : null })}
        />
        Fondo
        {st.bg !== null && (
          <input type="color" value={st.bg} onChange={(e) => set({ bg: e.target.value })} />
        )}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={st.border !== null}
          onChange={(e) => set({ border: e.target.checked ? "#0f1419" : null })}
        />
        Borde
        {st.border !== null && (
          <input type="color" value={st.border} onChange={(e) => set({ border: e.target.value })} />
        )}
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={st.outline}
          onChange={(e) => set({ outline: e.target.checked })}
        />
        Contorno en la letra (para leer sin fondo)
      </label>
    </>
  );
}

/** dy values that put a label at the top, center, bottom or just below a piece. */
function labelPositions(i: Item, l: LabelView): [string, number][] {
  const b = aabb(i);
  const h = labelBox(l.text || " ", l.style).h;
  // dy that puts the label's center at y (0 = default, on the bottom edge)
  const at = (y: number) => Math.round(y - (b.y1 - 4 - h / 2));
  return [
    ["Arriba", at(b.y0 + 4 + h / 2)],
    ["Centro", at((b.y0 + b.y1) / 2)],
    ["Abajo", 0],
    ["Debajo (fuera)", at(b.y1 + 4 + h / 2)],
  ];
}

function LabelInspector({
  i,
  labelKey,
  title,
  withText,
  onChange,
  onRemove,
  children,
}: {
  i: Item;
  labelKey: string;
  title: string;
  /** Edit the text here (extra labels; the main one is edited above, with its hint). */
  withText?: boolean;
  onChange: (f: (i: Item) => Item) => void;
  onRemove?: () => void;
  children?: React.ReactNode;
}) {
  const l = getLabel(i, labelKey);
  if (!l) return null;
  const set = (patch: Partial<LabelStyle>) =>
    onChange((x) => patchLabel(x, labelKey, { style: patch }));
  const btn = "rounded border border-line px-1 py-0.5 text-xs";
  return (
    <fieldset className="flex flex-col gap-1 rounded border border-line p-1.5 text-xs">
      <legend className="px-1 font-bold">{title}</legend>
      {withText && (
        <textarea
          value={l.text}
          rows={Math.min(6, Math.max(1, l.text.split("\n").length))}
          onChange={(e) => onChange((x) => patchLabel(x, labelKey, { text: e.target.value }))}
          className="resize-y rounded border border-line px-1 py-0.5 text-sm"
        />
      )}
      <LabelStyleControls st={l.style} set={set} />
      <span className="mt-1">Posición (o arrástrala en el plano)</span>
      <div className="grid grid-cols-2 gap-1">
        {labelPositions(i, l).map(([name, dy]) => (
          <button key={name} type="button" onClick={() => set({ dx: 0, dy })} className={btn}>
            {name}
          </button>
        ))}
      </div>
      <div className="mt-1 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => onChange((x) => patchLabel(x, labelKey, { style: null }))}
          className={btn}
        >
          Restablecer estilo y posición
        </button>
        {children}
        {onRemove && (
          <button type="button" onClick={onRemove} className={`${btn} border-hold text-hold`}>
            Quitar esta etiqueta
          </button>
        )}
      </div>
    </fieldset>
  );
}

function BuildingInspector({
  p,
  onChange,
  onDuplicate,
  onDelete,
}: {
  p: Path;
  onChange: (f: (p: Path) => Path) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const b = { ...BUILDING_DEFAULTS, ...p };
  const set = (patch: Partial<Path>) => onChange((x) => ({ ...x, ...patch }));
  const swatches = [
    "#64748b",
    "#475569",
    "#1d4ed8",
    "#0f766e",
    "#15803d",
    "#b45309",
    "#b91c1c",
    "#7c3aed",
    "#e5e7eb",
  ];
  return (
    <div className="flex flex-col gap-2 text-xs">
      <b className="text-sm">Edificio</b>
      <label className="flex flex-col">
        Nombre (Enter = nueva línea)
        <textarea
          value={p.name ?? ""}
          rows={Math.min(4, Math.max(1, (p.name ?? "").split("\n").length))}
          onChange={(e) => set({ name: e.target.value })}
          className="resize-y rounded border border-line px-1 py-0.5 text-sm"
        />
      </label>
      <div className="flex items-center gap-2">
        Letra
        <input
          type="color"
          value={b.nameColor}
          onChange={(e) => set({ nameColor: e.target.value })}
        />
        Tamaño
        <NumberInput
          value={b.nameSize}
          onChange={(v) => set({ nameSize: Math.min(120, Math.max(8, v)) })}
        />
      </div>
      <div className="flex items-center gap-2">
        Color
        <input type="color" value={b.fill} onChange={(e) => set({ fill: e.target.value })} />
      </div>
      <div className="flex flex-wrap gap-1">
        {swatches.map((c) => (
          <button
            key={c}
            type="button"
            title={c}
            onClick={() => set({ fill: c })}
            className={`h-5 w-5 rounded border ${b.fill === c ? "border-ink ring-2 ring-sky-400" : "border-line"}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        Pared
        <input type="color" value={b.stroke} onChange={(e) => set({ stroke: e.target.value })} />
      </div>
      <label className="flex items-center gap-2">
        Transparencia
        <input
          type="range"
          min={10}
          max={100}
          value={Math.round(b.opacity * 100)}
          onChange={(e) => set({ opacity: e.target.valueAsNumber / 100 })}
        />
        {Math.round(b.opacity * 100)} %
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={!!p.above}
          onChange={(e) => set({ above: e.target.checked })}
        />
        Encima de las piezas (como techo)
      </label>
      <p className="text-ink-3">
        {p.points.length} esquinas. Arrastra los puntos blancos para cambiar la forma, o el edificio
        para moverlo completo.
      </p>
      <button type="button" onClick={onDuplicate} className="rounded border border-line px-2 py-1">
        Duplicar (Ctrl+D)
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded border border-hold px-2 py-1 text-hold"
      >
        Borrar edificio (Supr)
      </button>
    </div>
  );
}

/** Several pieces selected: what can be done to all of them at once. */
function GroupInspector({
  items,
  onChangeAll,
  onRotate,
  onDuplicate,
  onDelete,
}: {
  items: Item[];
  onChangeAll: (f: (i: Item) => Item) => void;
  onRotate: (by: 90 | -90) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const btn = "flex-1 rounded border border-line px-2 py-0.5";
  return (
    <div className="flex flex-col gap-2 text-xs">
      <b className="text-sm">{items.length} piezas seleccionadas</b>
      <p className="text-ink-3">
        Arrastra cualquiera para moverlas juntas, o usa las flechas. Shift+clic agrega o quita una
        pieza; Shift+arrastrar en el fondo selecciona con un recuadro; Esc deselecciona.
      </p>
      <fieldset className="flex flex-col gap-1 rounded border border-line p-1.5">
        <legend className="px-1 font-bold">Etiqueta principal de todas</legend>
        <LabelStyleControls
          st={labelStyle(items[0])}
          set={(patch) => onChangeAll((x) => patchLabel(x, MAIN_LABEL, { style: patch }))}
        />
        <button
          type="button"
          onClick={() => onChangeAll((x) => patchLabel(x, MAIN_LABEL, { style: null }))}
          className="rounded border border-line px-1 py-0.5"
        >
          Restablecer estilo y posición
        </button>
      </fieldset>
      <div className="flex gap-1">
        <button type="button" onClick={() => onRotate(-90)} className={btn}>
          ↺ 90°
        </button>
        <button type="button" onClick={() => onRotate(90)} className={btn}>
          ↻ 90° (R)
        </button>
      </div>
      <button type="button" onClick={onDuplicate} className="rounded border border-line px-2 py-1">
        Duplicar todas (Ctrl+D)
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded border border-hold px-2 py-1 text-hold"
      >
        Borrar todas (Supr)
      </button>
    </div>
  );
}

function ItemInspector({
  i,
  piece,
  onChange,
  onRotate,
  onDuplicate,
  onDelete,
  onOrder,
  onStyleAll,
}: {
  i: Item;
  piece: Piece | undefined;
  onChange: (f: (i: Item) => Item) => void;
  onRotate: (by: 90 | -90) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOrder: (front: boolean) => void;
  onStyleAll: (samePiece: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <b>{piece?.label ?? i.piece}</b>
      <label className="flex flex-col text-xs">
        Etiqueta{" "}
        {piece?.kind === "machine" ? "(nombre de la máquina, p. ej. DCM 43)" : "(opcional)"}
        <textarea
          value={i.label}
          rows={Math.min(6, Math.max(1, i.label.split("\n").length))}
          onChange={(e) => onChange((x) => ({ ...x, label: e.target.value }))}
          className="resize-y rounded border border-line px-1 py-0.5 text-sm"
        />
        <span className="text-ink-3">Enter = nueva línea</span>
      </label>
      {i.label && (
        <LabelInspector
          i={i}
          labelKey={MAIN_LABEL}
          title="Estilo de la etiqueta"
          onChange={onChange}
        >
          <button
            type="button"
            onClick={() => onStyleAll(true)}
            className="rounded border border-line px-1 py-0.5 text-xs"
          >
            Aplicar este estilo a todas: {piece?.label ?? i.piece}
          </button>
          <button
            type="button"
            onClick={() => onStyleAll(false)}
            className="rounded border border-line px-1 py-0.5 text-xs"
          >
            Aplicar este estilo a todas las etiquetas
          </button>
        </LabelInspector>
      )}
      {(i.extraLabels ?? []).map((l, k) => (
        <LabelInspector
          key={l.id}
          i={i}
          labelKey={l.id}
          title={`Etiqueta ${k + 2}`}
          withText
          onChange={onChange}
          onRemove={() =>
            onChange((x) => ({ ...x, extraLabels: x.extraLabels?.filter((e) => e.id !== l.id) }))
          }
        />
      ))}
      <button
        type="button"
        onClick={() =>
          onChange((x) => {
            const text = "Nueva etiqueta";
            // start at the center, so it does not cover the main label
            const dy = labelPositions(x, { key: "", text, style: labelStyle(x) })[1][1];
            const extra = { id: newId("lb"), text, style: { dy } };
            return { ...x, extraLabels: [...(x.extraLabels ?? []), extra] };
          })
        }
        className="rounded border border-line px-2 py-0.5 text-xs"
      >
        + Agregar otra etiqueta
      </button>
      <div className="grid grid-cols-2 gap-1 text-xs">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1">
            {{ x: "X", y: "Y", w: "Ancho", h: "Alto" }[k]}
            <NumberInput
              value={i[k]}
              onChange={(v) =>
                onChange((x) => ({ ...x, [k]: Math.max(k === "w" || k === "h" ? 5 : -99999, v) }))
              }
            />
          </label>
        ))}
      </div>
      {piece && piece.id !== ZEBRA && (
        <button
          type="button"
          onClick={() => onChange((x) => ({ ...x, w: piece.w, h: piece.h }))}
          className="rounded border border-line px-2 py-0.5 text-xs"
        >
          Tamaño original ({piece.w}×{piece.h})
        </button>
      )}
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => onRotate(-90)}
          className="flex-1 rounded border border-line px-2 py-0.5"
        >
          ↺ 90°
        </button>
        <button
          type="button"
          onClick={() => onRotate(90)}
          className="flex-1 rounded border border-line px-2 py-0.5"
        >
          ↻ 90° (R)
        </button>
      </div>
      <p className="text-xs text-ink-3">Rotación: {i.rot}°</p>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => onOrder(true)}
          className="flex-1 rounded border border-line px-2 py-0.5 text-xs"
        >
          Al frente
        </button>
        <button
          type="button"
          onClick={() => onOrder(false)}
          className="flex-1 rounded border border-line px-2 py-0.5 text-xs"
        >
          Al fondo
        </button>
      </div>
      <button type="button" onClick={onDuplicate} className="rounded border border-line px-2 py-1">
        Duplicar (Ctrl+D)
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="rounded border border-hold px-2 py-1 text-hold"
      >
        Borrar (Supr)
      </button>
    </div>
  );
}
