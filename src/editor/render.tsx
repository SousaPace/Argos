/**
 * Drawing of a plant layout (pieces, labels, aisles, walls, fences, buildings), shared by the layout
 * editor and the live plant map so both show exactly the same plan.
 */
import {
  BUILDING_DEFAULTS,
  PATH_WIDTH,
  MAIN_LABEL,
  ZEBRA,
  itemLabels,
  type Item,
  type LabelStyle,
  type LabelView,
  type Path,
  type Piece,
} from "./layout";

/** Gray of the "camino gris" path; also the floor of the live map (plant request, 2026-11-09). */
/** Plant floor inside the walls: the concrete texture's base tone (darker than #9ca3af, 2026-11-17; a touch darker again the same day). */
export const GRAY_FLOOR = "#838588";

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** Patterns the drawing refers to (cyclone fence mesh, zebra crossing): put once inside <defs>. */
export function LayoutPatterns() {
  return (
    <>
      {/* cyclone fence: galvanized wire diamonds */}
      <pattern id="mesh" width={6} height={6} patternUnits="userSpaceOnUse">
        <path d="M0 0L6 6M6 0L0 6" stroke="#d1d5db" strokeWidth={0.9} />
      </pattern>
      <pattern id="zebra" width={8} height={8} patternUnits="userSpaceOnUse">
        <rect width={8} height={8} fill="#1f9d3a" />
        <rect width={4} height={8} fill="#ffffff" />
      </pattern>
    </>
  );
}

/** Axis-aligned box an item covers on the floor (rotation is in 90° steps). */
export function aabb(i: Item): Box {
  const cx = i.x + i.w / 2;
  const cy = i.y + i.h / 2;
  const turned = i.rot === 90 || i.rot === 270;
  const w = turned ? i.h : i.w;
  const h = turned ? i.w : i.h;
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}

export function PathView({
  p,
  selected = false,
  draft,
  editable = true,
}: {
  p: Path;
  selected?: boolean;
  draft?: boolean;
  editable?: boolean;
}) {
  if (p.kind === "building")
    return <BuildingView p={p} selected={selected} draft={draft} editable={editable} />;
  const d = p.points.map((q, i) => `${i ? "L" : "M"}${q.x} ${q.y}`).join(" ");
  const w = PATH_WIDTH[p.kind];
  return (
    <g
      data-path={draft ? undefined : p.id}
      className={draft ? "pointer-events-none" : editable ? "cursor-move" : undefined}
      opacity={draft ? 0.7 : 1}
    >
      {selected && (
        <path
          d={d}
          fill="none"
          stroke="#ffffff"
          strokeWidth={w + 10}
          strokeLinejoin="round"
          opacity={0.5}
        />
      )}
      {/* green = pedestrian safe walkway; blue dashed = forklift lane (plant convention) */}
      {p.kind === "wall" ? (
        <>
          {/* concrete block wall: dark edge, lighter top */}
          <path
            d={d}
            fill="none"
            stroke="#3f3f46"
            strokeWidth={w}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <path
            d={d}
            fill="none"
            stroke="#a1a1aa"
            strokeWidth={w - 4}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </>
      ) : p.kind === "fence" ? (
        <>
          {/* cyclone fence: mesh between two rails, a post every ~40 */}
          <path d={d} fill="none" stroke="#6b7280" strokeWidth={w} strokeLinejoin="miter" />
          <path
            d={d}
            fill="none"
            stroke="url(#mesh)"
            strokeWidth={w - 1.5}
            strokeLinejoin="miter"
          />
          <path
            d={d}
            fill="none"
            stroke="#374151"
            strokeWidth={w + 4}
            strokeDasharray="4 36"
            strokeLinecap="butt"
          />
        </>
      ) : p.kind === "railing" ? (
        <>
          {/* yellow safety railing: steel tube with a dark edge and a highlight, gray posts */}
          <path
            d={d}
            fill="none"
            stroke="#3f3f46"
            strokeWidth={w + 3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={d}
            fill="none"
            stroke="#facc15"
            strokeWidth={w}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={d}
            fill="none"
            stroke="#fef08a"
            strokeWidth={w * 0.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={d}
            fill="none"
            stroke="#4b5563"
            strokeWidth={w + 6}
            strokeDasharray="5 45"
            strokeLinecap="butt"
          />
        </>
      ) : p.kind === "yellow" ? (
        <>
          {/* invisible wider band: a 3-unit line is hard to click */}
          <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
          <path
            d={d}
            fill="none"
            stroke="#facc15"
            strokeWidth={w}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </>
      ) : p.kind === "gray" ? (
        <path
          d={d}
          fill="none"
          stroke={GRAY_FLOOR}
          strokeWidth={w}
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      ) : p.kind === "walk" ? (
        <>
          <path
            d={d}
            fill="none"
            stroke="#e8e01c"
            strokeWidth={w + 4}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
          <path
            d={d}
            fill="none"
            stroke="#1f9d3a"
            strokeWidth={w}
            strokeLinecap="square"
            strokeLinejoin="miter"
          />
        </>
      ) : (
        <>
          <path
            d={d}
            fill="none"
            stroke="#2563eb"
            strokeWidth={w}
            strokeLinecap="square"
            strokeLinejoin="miter"
            opacity={0.85}
          />
          <path d={d} fill="none" stroke="#ffffff" strokeWidth={1.5} strokeDasharray="6 5" />
        </>
      )}
    </g>
  );
}

/** A closed shape filled with a color: a building / room drawn point by point. */
export function BuildingView({
  p,
  selected = false,
  draft,
  editable = true,
}: {
  p: Path;
  selected?: boolean;
  draft?: boolean;
  editable?: boolean;
}) {
  const b = { ...BUILDING_DEFAULTS, ...p };
  const pts = p.points.map((q) => `${q.x},${q.y}`).join(" ");
  return (
    <g
      data-path={draft ? undefined : p.id}
      className={draft ? "pointer-events-none" : editable ? "cursor-move" : undefined}
      opacity={draft ? 0.7 : 1}
    >
      {/* drop shadow, so it reads as a raised structure */}
      <polygon points={pts} fill="#000000" opacity={0.35} transform="translate(6 6)" />
      <polygon
        points={pts}
        fill={b.fill}
        fillOpacity={b.opacity}
        stroke={b.stroke}
        strokeWidth={PATH_WIDTH.building}
        strokeLinejoin="miter"
      />
      {selected && (
        <polygon
          points={pts}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={2}
          strokeDasharray="6 4"
          pointerEvents="none"
        />
      )}
    </g>
  );
}

/** A building's name, centered on its shape. */
export function BuildingName({ p }: { p: Path }) {
  const b = { ...BUILDING_DEFAULTS, ...p };
  const xs = p.points.map((q) => q.x);
  const ys = p.points.map((q) => q.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (!p.name) return null;
  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={b.nameSize}
      fontWeight={900}
      fill={b.nameColor}
      stroke="#000000"
      strokeWidth={Math.max(2, b.nameSize / 6)}
      paintOrder="stroke"
      strokeLinejoin="round"
      pointerEvents="none"
    >
      {p.name.split("\n").map((line, k, all) => (
        <tspan
          key={k}
          x={cx}
          dy={k === 0 ? -((all.length - 1) * LINE * b.nameSize) / 2 : LINE * b.nameSize}
        >
          {line || "\u00a0"}
        </tspan>
      ))}
    </text>
  );
}

export function ItemView({
  i,
  piece,
  selected = false,
  mainStyle,
  editable = true,
}: {
  i: Item;
  piece: Piece | undefined;
  selected?: boolean;
  /** Overrides the look of the main label (the live map paints a machine's in its status color). */
  mainStyle?: Partial<LabelStyle>;
  /** Editor: draggable cursors. The live map draws it read-only. */
  editable?: boolean;
}) {
  const cx = i.x + i.w / 2;
  const cy = i.y + i.h / 2;
  const b = aabb(i);
  const labels = itemLabels(i).map((l) =>
    l.key === MAIN_LABEL && mainStyle ? { ...l, style: { ...l.style, ...mainStyle } } : l,
  );
  return (
    <g data-item={i.id} className={editable ? "cursor-move" : undefined}>
      <g transform={`rotate(${i.rot} ${cx} ${cy})`}>
        {i.piece === ZEBRA ? (
          <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="url(#zebra)" />
        ) : piece ? (
          <image
            href={piece.src}
            x={i.x}
            y={i.y}
            width={i.w}
            height={i.h}
            preserveAspectRatio="none"
          />
        ) : (
          <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="#f0f" />
        )}
      </g>
      {labels.map((l) => (
        <ItemLabel key={l.key} id={i.id} l={l} b={b} editable={editable} />
      ))}
      {selected && (
        <rect
          x={b.x0}
          y={b.y0}
          width={b.x1 - b.x0}
          height={b.y1 - b.y0}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={2}
          strokeDasharray="6 4"
          pointerEvents="none"
        />
      )}
    </g>
  );
}

export const LINE = 1.2; // line height, in font sizes

/** Label box size for a text (estimated: no layout pass inside the SVG). Enter = new line. */
export function labelBox(text: string, st: LabelStyle) {
  const lines = text.split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const w = Math.max(st.size * 4.5, longest * st.size * (st.bold ? 0.7 : 0.62) + st.size);
  return { w, h: st.size * (0.35 + LINE * lines.length), lines };
}

/** Label of a piece: by default a white tag centered on its bottom edge; drag it to move it. */
export function ItemLabel({
  id,
  l,
  b,
  editable = true,
}: {
  id: string;
  l: LabelView;
  b: Box;
  editable?: boolean;
}) {
  const st = l.style;
  const box = labelBox(l.text, st);
  const cx = (b.x0 + b.x1) / 2 + st.dx;
  const cy = b.y1 - 4 - box.h / 2 + st.dy;
  return (
    <g
      data-label={`${id}|${l.key}`}
      className={editable ? "cursor-grab" : undefined}
      transform={st.rot ? `rotate(${st.rot} ${cx} ${cy})` : undefined}
    >
      {st.bg || st.border ? (
        <rect
          x={cx - box.w / 2}
          y={cy - box.h / 2}
          width={box.w}
          height={box.h}
          rx={4}
          fill={st.bg ?? "none"}
          stroke={st.border ?? "none"}
          strokeWidth={1.5}
        />
      ) : (
        // invisible, so a label without background can still be grabbed
        <rect
          x={cx - box.w / 2}
          y={cy - box.h / 2}
          width={box.w}
          height={box.h}
          fill="transparent"
        />
      )}
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={st.size}
        fontWeight={st.bold ? 900 : 500}
        fill={st.color}
        stroke={
          st.outline
            ? st.color === "#000000" || st.color === "#0f1419"
              ? "#ffffff"
              : "#000000"
            : undefined
        }
        strokeWidth={st.outline ? Math.max(2, st.size / 5) : undefined}
        paintOrder="stroke"
        strokeLinejoin="round"
      >
        {box.lines.map((line, k) => (
          <tspan
            key={k}
            x={cx}
            dy={k === 0 ? -((box.lines.length - 1) * LINE * st.size) / 2 : LINE * st.size}
          >
            {/* an empty line still takes its height */}
            {line || "\u00a0"}
          </tspan>
        ))}
      </text>
    </g>
  );
}
