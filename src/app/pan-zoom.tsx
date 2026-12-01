"use client";

import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/** Area of the plan shown (an SVG viewBox). */
export type ViewBox = { x: number; y: number; w: number; h: number };

const STEP = 1.25; // one wheel notch / button press
const DRAG_PX = 4; // moving less than this is a click, not a drag

/**
 * Zoom (wheel, buttons) and pan (drag) over an SVG map. Starts showing `home` (100 %; the whole plan
 * `fit` if not given) and keeps the chosen view across data refreshes; a new plan resets it. A drag never triggers the click
 * of what it started on, so machines stay clickable.
 */
export function usePanZoom(fit: ViewBox, home: ViewBox = fit) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox | null>(null); // null = home
  const fitKey = `${fit.x},${fit.y},${fit.w},${fit.h}`;
  const [shownFit, setShownFit] = useState(fitKey);
  if (shownFit !== fitKey) {
    setShownFit(fitKey);
    setView(null);
  }
  const moved = useRef(false);

  /** Screen point → plan coordinates. */
  const toPlan = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }, []);

  /** Zoom by `k` (< 1 = closer) keeping `at` (plan coordinates) still on screen. */
  const zoom = useCallback(
    (k: number, at?: { x: number; y: number }) =>
      setView((cur) => {
        const v = cur ?? home;
        // from 20× closer than home to a bit farther than the whole plan
        const whole = home.w * Math.max(fit.w / home.w, fit.h / home.h);
        const w = Math.min(whole * 1.5, Math.max(home.w / 20, v.w * k));
        const f = w / v.w;
        const c = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
        return { x: c.x - (c.x - v.x) * f, y: c.y - (c.y - v.y) * f, w, h: v.h * f };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fitKey],
  );

  // Wheel: a native listener, the only way to stop the page from scrolling as well.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1 / STEP : STEP, toPlan(e.clientX, e.clientY) ?? undefined);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoom, toPlan]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!m) return;
    const start = { x: e.clientX, y: e.clientY };
    const from = view ?? home;
    moved.current = false;
    // window listeners (no pointer capture): a plain click still reaches the machine under it
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      if (!moved.current && Math.hypot(dx, dy) < DRAG_PX) return;
      moved.current = true;
      setView({ ...from, x: from.x - dx / m.a, y: from.y - dy / m.d });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Swallow the click that ends a drag. */
  const onClickCapture = (e: React.MouseEvent) => {
    if (!moved.current) return;
    moved.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  const v = view ?? home;
  return {
    svgRef,
    viewBox: `${v.x} ${v.y} ${v.w} ${v.h}`,
    /** 100 % = home. */
    percent: Math.round((home.w / v.w) * 100),
    zoomed: view !== null,
    svgProps: { onPointerDown, onClickCapture },
    zoomIn: () => zoom(1 / STEP),
    zoomOut: () => zoom(STEP),
    reset: () => setView(null),
  };
}

/**
 * One compact floating bar over the map: [−] [64 %] [+] [Ajustar]. White, 1px border, floating
 * shadow; the percentage keeps its width (tabular) so the bar never shifts while zooming.
 */
export function ZoomControls({
  percent,
  zoomed,
  onIn,
  onOut,
  onReset,
}: {
  percent: number;
  zoomed: boolean;
  onIn: () => void;
  onOut: () => void;
  onReset: () => void;
}) {
  const btn =
    "inline-flex h-7 items-center justify-center gap-1 rounded-[5px] px-1.5 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div
      role="toolbar"
      aria-label="Zoom del mapa"
      className="absolute top-2 right-2 flex items-center gap-0.5 rounded-control border border-line bg-panel p-0.5 shadow-float"
    >
      <button
        type="button"
        onClick={onOut}
        className={`${btn} w-7`}
        title="Alejar (rueda del mouse)"
        aria-label="Alejar"
      >
        <ZoomOut size={16} aria-hidden />
      </button>
      <span
        className="tabular min-w-[3.25rem] text-center text-xs font-semibold text-ink-3"
        aria-live="polite"
        title="Zoom actual (100 % = vista inicial)"
      >
        {percent} %
      </span>
      <button
        type="button"
        onClick={onIn}
        className={`${btn} w-7`}
        title="Acercar (rueda del mouse)"
        aria-label="Acercar"
      >
        <ZoomIn size={16} aria-hidden />
      </button>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
      <button
        type="button"
        onClick={onReset}
        disabled={!zoomed}
        className={btn}
        title="Volver a la vista inicial (100 %)"
        aria-label="Ajustar: volver a la vista inicial"
      >
        <Maximize size={14} aria-hidden />
        Ajustar
      </button>
    </div>
  );
}
