# ARGOS — Design System ("Industrial Enterprise UI")

Visual identity of Argos (Orion Castings' plant Digital Twin), adopted 2026-11-30. Goal: the same
information, clearer — dense, calm, professional. **Only the look changes; the engine never does**
(rules, formulas, data sources, refresh rates, permissions, map geometry).

## 1. Where things live (single source of truth)

| What | File |
|---|---|
| Color, radius, shadow, font tokens for Tailwind classes | `src/app/globals.css` (`@theme`) |
| Same colors as constants for SVG fills and Excel | `src/ui/tokens.ts` — **change both together** |
| Components (Panel, KpiCard, Banner, Badge, StatusLegend, table classes, buttons…) | `src/ui/kit.tsx` |
| Charts (BarChart, Donut, PlanVsActualChart, Swatch) | `src/ui/charts.tsx` |
| Navigation bar | `src/ui/header.tsx` |
| Fonts (local, no CDN) | `src/app/fonts/` loaded in `src/app/layout.tsx` |
| Logos | `public/brand/` |

Never write a loose hex in a screen. Use a class (`bg-panel`, `text-ink-3`, `border-line`,
`bg-status-fault`…) or a constant from `tokens.ts`. Exceptions: the plant drawing's own artwork.

## 2. Brand assets (`public/brand/`)

| File | Use |
|---|---|
| `orion-castings-light.png` | Corporate logo, white, on the navy bar (dominant brand) |
| `argos-logo-light.png` | Argos logotype, white letters + blue accents: dark backgrounds |
| `argos-logo.png` | Argos logotype, original black + blue: light backgrounds (login) |
| `argos-isotype-light.png` / `argos-isotype.png` | AO monogram, compact nav (< xl) and small spaces |
| `src/app/icon.png`, `apple-icon.png` | Favicon / app icon: light isotype on an Orion Navy square |

Variants are made only from the official PNGs (recolor black → white, blue kept). Never redraw
the logos in HTML text, never stretch or crop them. Don't show the isotype and logotype side by
side, and never use the isotype as decoration on cards.

## 3. Color

**Identity:** Orion Navy `brand` #182F49 (navigation, primary buttons) · Deep Navy `brand-dark`
#101E30 (primary hover) · Argos Blue `accent` #3279B8 (interaction, selection, real production) ·
Industrial Silver `silver` #A4ADB8.

**Surfaces (light):** `canvas` #F1F4F8 page · `panel` #FFF cards · `surface-2` #E9EEF4 table
headers, secondary · `line` #DCE2E9 borders · `ink` #17212B text · `ink-3` #64748B secondary ·
`ink-disabled` #94A3B8 · `selected` #E3EDF8 · `hover` #EDF2F7.

**Dark mode:** prepared under `:root[data-theme="dark"]` (surfaces and text only). There is no
theme switch yet; adding one is a product decision.

**Machine states (Symphony):** same codes and meaning as the monitoring screen, Argos tones —
OK #2563EB · Process #EAB308 · Fault #DC2626 · Down #EA580C · Die setup #9333EA · Offline #334155
· Running (independent indicator) #16A34A · Sin datos #CBD5E1. Classes `bg-status-*`; constants
`STATUS` in tokens.ts; labels via `statusStyle()` in `src/symphony/status.ts`. Always with text:
use `StatusLegend` / `StatusBadge` / `StatusSwatch`, never color alone. "Sin datos" is never drawn
as Offline nor as productive time.

**Semantic tones** (soft background + dark text; classes `bg-X-bg text-X`): info (`wait`)
#EFF6FF/#1D4ED8 · success (`ok`) #F0FDF4/#15803D · warning (`warn`) #FFFBEB/#92400E · critical
(`hold`) #FEF2F2/#B91C1C · neutral #F1F5F9/#475569 · rework #F5F3FF/#7E22CE. Alerts get a 3px
left edge (`Banner`), never a fully red card.

**Charts** (`CHART` in tokens.ts): real/good shots #3279B8 · expected #93B8E0 · target and moving
average #182F49 · scrap #DC2626 · positive #16A34A / negative #DC2626 · historical #94A3B8 · grid
#DCE2E9 · axes #64748B · forecast range #DBEAFE. A metric has ONE color on every screen. Series
also differ by shape (bar / line / dashed mark), not only by color. Forecasts are never solid:
dashed outline + light fill.

Red, yellow, green, orange and purple are reserved for meaning, never decoration.

## 4. Type

Inter (UI, `font-sans`) and IBM Plex Mono (`font-mono`) for part numbers, molds, machine codes,
timestamps — not for everything. Numbers that update use `.tabular` (tabular-nums).

| Element | Size / weight |
|---|---|
| Page title | 18–24 px / 600 |
| Card title | 14 px / 600 |
| KPI main | 28 px / 700 (`KpiCard`) |
| Body | 13–14 px |
| Dense tables | 12 px |
| Labels / metadata | 11–12 px |

Never trade information density for bigger type.

## 5. Shape, spacing, depth

Cards 8 px radius (`rounded-card`) · buttons/inputs 6 px (`rounded-control`) · badges 4 px
(`rounded-badge`). Borders 1 px `border-line`; the old 2 px black borders are gone except where
they mean something on the plant map. Shadow `shadow-card` (0 1px 3px rgba(16,30,48,.06)) only for
hierarchy; `shadow-float` for floating controls on the map. Spacing scale 4/8/12/16/20/24/32 px.
No glassmorphism, glows, gradients, big radii or entrance animations; transitions 100–180 ms,
off under `prefers-reduced-motion`.

## 6. Components (`src/ui/kit.tsx`)

- `PageHeader` — compact title + subtitle + right-side controls.
- `Panel` / `SectionHeader` — white card, 1 px border, header row.
- `KpiCard` — label / value / context; tones `default`, `critical` (scrap), `warning`, `gap`
  (DATA GAP: dashed amber, never a 0 standing in for missing data), `projection` (dashed blue),
  `success`.
- `Badge`, `Banner` (alerts, permission notices, data-integrity warnings), `EmptyState`.
- `LiveIndicator` — green dot ONLY when the data is fresh; amber otherwise.
- `StatusLegend`, `StatusSwatch`, `StatusBadge` — one legend for map, production and history.
- `table.*` — dense table classes (sticky light header, 1 px dividers, right-aligned tabular
  numbers, `mono` for identifiers).
- `btnPrimary`, `btnSecondary`, `btnIcon`, `inputClass`, `labelClass`, `segmented` + `segItem()`.
- Icons: `lucide-react`, 14–18 px, inherit color, with an accessible name when there is no text.
  Never emojis as icons; never icons on every label.

## 7. Screens

Header: Orion Castings | Argos, tabs with icons (Mapa, Producción, Historial, Estadísticas,
Planeador), Entrar/Salir. Map stays dominant (≈70 % width, graphite backdrop `map-backdrop`
#232B33). Production must fit one screen with no scroll. Wide tables stay tables (no cards per
row); long tables and the Gantt scroll inside their panel only.

## 7b. Argos 2.0 additions (2026-12-01)

Details and rules: `docs/INTELIGENCIA_OPERATIVA.md`.

- Tokens: `CHART.below` #94A3B8 (machine under its standard, never red), `CHART.goal` #475569
  (target marks, dashed; the moving average stays navy and continuous), urgency tones
  `--color-urgency-{high,medium,low}[-bg]` (#FEE2E2/#B91C1C, #FEF3C7/#92400E, #DBEAFE/#1D4ED8) =
  `URGENCY` in tokens.ts.
- Components: `GoalProgress` (`src/ui/goal-progress.tsx`, progress vs a comparable target, 6 px bar,
  neutral time-elapsed mark), `OperationalInsights` (`src/app/estadisticas/operational-insights.tsx`,
  list of `OperationalInsight` from `src/insights/types.ts`; projections dashed + "proyección"),
  `ExceptionIndicator` / `ExceptionDetail` (`src/app/planeador/exceptions-panel.tsx`).
- Charts: `BarDatum.color` per bar; the reference line label is plain text with a white halo (no
  capsule); `niceMax` pads 5 % with fine fixed steps.
- Navigation bar: sticky, 32 px between brand and tabs, one focus/hover/active style.
- Every internal scroll container is `relative` (sr-only labels otherwise stretch the page).

## 8. Checklist for a new screen or change

1. Tokens/classes only, no loose hex. 2. Panels from `Panel`/`KpiCard`. 3. State colors from
`STATUS`/`statusStyle`, always with text. 4. Missing data stays visible as missing. 5. No new
dependency for looks. 6. Typecheck, lint, tests, and a screenshot at 1366×768 and 1920×1080.
