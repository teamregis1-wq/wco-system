/**
 * ATLAS design tokens: the single source of truth.
 *
 * `tokensCss()` turns these into CSS custom properties (rendered once by
 * <ThemeTokens/> in app/layout.tsx), so CSS uses `var(--atlas-…)` and
 * TypeScript (Leaflet layers, Recharts) imports the same values from here.
 *
 * Contrast (WCAG 2.x, measured; on white unless stated; AA body text needs 4.5:1):
 *   ink 14.80 · inkSoft 6.93 (6.47 on bg) · emerald 5.41 · emerald on mint 4.64
 *   white on emerald 5.41 · white on forest 12.07 · mint on forest 10.36 · ink on mint 12.70
 *   amberInk on amberBg 5.36 · danger on dangerBg 5.75 · info on infoBg 5.95
 *   muted 3.28 and amber 3.64 → large text, icons and borders only (use amberInk for text)
 *   fresh 2.97 → fills/strokes only
 */

/**
 * The palette: four tone families plus green-tinted neutrals. Every colour in the UI (surfaces,
 * text, charts, map overlays, chips) is a tone of one of these, so everything complements.
 *   grove  the brand green: frame, actions, recorded data, density, selection
 *   amber  the one warm accent: what matters most (headline figures, forecasts, highlights, notes)
 *   sea    the cool companion: information, cold spots, the "fried food" type, live positions
 *   clay   the alarm tone: hot spots, errors, destructive actions
 * Tones run light (50) → dark (900); lighter tones are fills and washes, darker tones are text.
 */
export const palette = {
  grove: { 50: "#F2F8F4", 100: "#E3F2E8", 200: "#C8E8D4", 300: "#9FD6B4", 400: "#63BC8A", 500: "#39A96B",
           600: "#1F8A5A", 700: "#18794E", 800: "#145F40", 900: "#123D32", 950: "#0C2A22" },
  amber: { 50: "#FFF9EE", 100: "#FCEFD5", 200: "#F5DCA8", 300: "#F0C46E", 400: "#E6AA45", 500: "#CC8B26",
           600: "#B7791F", 700: "#8A5A12" },
  sea:   { 50: "#F0F5F9", 100: "#E1EBF3", 200: "#C2D4E3", 300: "#9AB5CC", 400: "#6E93B3", 500: "#4A7499",
           600: "#3D6690", 700: "#2F5E8C" },
  clay:  { 50: "#FCF0ED", 100: "#F8DED8", 200: "#EFC2B8", 300: "#E29482", 400: "#CC6D58", 500: "#B4544B",
           600: "#A8423A", 700: "#8A2F25" },
} as const;

export const color = {
  forest: "#123D32",     // the frame: nav dock, command bar, information sheets
  emerald: "#18794E",    // primary actions, routes
  emeraldHover: "#126640",
  fresh: "#39A96B",      // fills, selected markers, positive deltas
  mint: "#DDF3E5",       // selected states
  bg: "#F4F8F5",         // app background
  white: "#FFFFFF",
  surfaceAlt: "#F9FBFA", // zebra rows, inset wells
  ink: "#202A25",        // primary text
  inkSoft: "#4F5D55",    // secondary text (AA on white and bg)
  muted: "#84918A",      // decorative / large text only
  line: "#E5ECE7",       // hairlines
  lineStrong: "#CBD6CF", // control borders
  amber: "#B7791F",      // annotations, warnings (the one warm accent)
  amberInk: "#8A5A12",
  amberBg: "#FBF3E4",
  gold: "#E6AA45",       // bright amber for fills and highlights (never text on white)
  danger: "#A8423A",     // = clay 600, the hot-spot red (6.0:1 on white, 5.3:1 on dangerBg)
  dangerBg: "#FCEEEB",
  info: "#2F5E8C",       // = sea 700 (5.9:1 on infoBg)
  infoBg: "#EAF1F8",
} as const;

/**
 * Charts: one meaning per colour on every graph.
 *   recorded → deep grove line (solid) · forecast → amber line (dashed) with a soft amber band
 *   bars → grove gradient; the selected bar is emerald, the others fade to grove 200
 *   comparison / baseline → neutral stone · grid and axes stay quiet
 */
export const chart = {
  recorded: palette.grove[800],
  forecast: palette.amber[500],
  bar: palette.grove[500],
  barStrong: palette.grove[700],
  barSoft: palette.grove[200],
  baseline: "#A9B8AF",
  secondary: palette.grove[300],
  grid: "#E8EFEA",
  axis: "#5B6A62",
  cursor: "rgba(57,169,107,0.08)",
  tooltipBorder: "#D3E5D9",
} as const;

/**
 * Establishment types (Design Update 4 final, muted): map markers, legends, chips, list cards,
 * info cards, charts and print. Keys are the database values (establishments.type).
 *   fast_food  "Fast Food chains"          green  #3F7F5A  white numbers 4.78:1
 *   restaurant "Restaurants & Cafés"       yellow #DDB944  dark-ink numbers 7.82:1 (brightened from #C9A646)
 *   fried_food "Fried Food establishments" blue   #44729E  white numbers 5.06:1
 * The marker green is deliberately not the UI emerald (color.emerald #18794E), which stays
 * for buttons and selection accents.
 */
export const classColor: Record<string, string> = {
  restaurant: "#DDB944",
  fast_food: "#3F7F5A",
  fried_food: "#44729E",
};
/** Number colour inside a disc of that type (WCAG AA). */
export const classInk: Record<string, string> = {
  restaurant: "#202A25",
  fast_food: "#FFFFFF",
  fried_food: "#FFFFFF",
};
/** Yellow type fills get the stronger rings (0.30 / 0.14) so they stay visible on light basemaps. */
export const classYellow: Record<string, boolean> = { restaurant: true };
export const classLabel: Record<string, string> = {
  restaurant: "Restaurant",
  fast_food: "Fast food",
  fried_food: "Fried food",
};


/**
 * Gi* hotspot layer: muted palette (Design Update 4 final, approved). Same meaning as before
 * (red hot, yellow hot 90 %, blue cold, grey not significant). `ink` is the number colour inside
 * the disc; every pair passes WCAG AA (≥ 4.5:1):
 *   hot99 #A8423A white 5.99 · hot95 #B4544B white 4.87 · hot90 #DCC062 ink 8.29
 *   cold99 #3D6690 white 6.00 · cold95 #4A7499 white 4.94 · cold90 #9AB5CC ink 6.94 · ns #A9B1AC ink 6.74
 */
export const hotspotPalette = {
  hot99:  { color: "#A8423A", ink: "#FFFFFF", label: "Hot spot 99%" },
  hot95:  { color: "#B4544B", ink: "#FFFFFF", label: "Hot spot 95%" },
  hot90:  { color: "#DCC062", ink: "#202A25", label: "Hot spot 90%" },
  cold99: { color: "#3D6690", ink: "#FFFFFF", label: "Cold spot 99%" },
  cold95: { color: "#4A7499", ink: "#FFFFFF", label: "Cold spot 95%" },
  cold90: { color: "#9AB5CC", ink: "#202A25", label: "Cold spot 90%" },
  ns:     { color: "#A9B1AC", ink: "#202A25", label: "Not significant" },
} as const;
export type HotspotKey = keyof typeof hotspotPalette;
/** Yellow Gi* fills (stronger rings). */
export const hotspotYellow: Partial<Record<HotspotKey, boolean>> = { hot90: true };

/** Establishment-type colours for markers (same tokens as classColor; kept as an alias for existing imports). */
export const hotspotTypeColor: Record<string, string> = classColor;

/**
 * Getis-Ord Gi* categories as returned by /gis/hotspots (category), read from the
 * hotspot palette above so markers, legends, charts and print all use one set of colours.
 */
export const giColor: Record<string, string> = {
  high: hotspotPalette.hot99.color,       // hot spot, p < 0.01
  medium: hotspotPalette.hot95.color,     // hot spot, p < 0.05
  low: hotspotPalette.ns.color,           // not significant
  coldspot: hotspotPalette.cold95.color,  // cold spot, p < 0.05
};

/** Sequential green ramp for densities and choropleths (light → dark). */
export const greenRamp = ["#EEF7F1", "#CDEBD7", "#9DD6B2", "#5FB884", "#2E9161", "#18794E", "#123D32"] as const;

export const font = {
  sans: "var(--atlas-font-sans), system-ui, sans-serif",
  mono: "var(--atlas-font-mono), ui-monospace, monospace",
} as const;

/**
 * Type scale (Design Update 2). Base UI size 13 px. Use only these steps
 * (classes .t-display … .t-mono-sm in atlas-ui.css):
 *   display  20 / 700 / -0.015em / lh 1.2   entity name (Inspector), module title
 *   title    15 / 650 / -0.01em / 1.3       panel titles
 *   item   13.5 / 600 / 1.35                list item names
 *   body     13 / 450 / 1.5                 values, text
 *   meta     12 / 450 / 1.45 / soft ink     secondary lines; units next to numbers
 *   label    12 / 600 / UPPERCASE / +0.05em / soft ink  field, stat and column labels (12 px floor)
 *   stat     17 / 600 / mono / tabular      stat tile values
 *   monoSm   12 / 500 / mono / tabular      IDs, coordinates, counts
 * Charts: axis labels 11 px, tooltip text 12 px. Icons: 14 / 16 / 18.
 */
export const typeScale = {
  display: { size: 20, weight: 700, tracking: "-0.015em", lh: 1.2 },
  title:   { size: 15, weight: 650, tracking: "-0.01em", lh: 1.3 },
  item:    { size: 13.5, weight: 600, tracking: "0", lh: 1.35 },
  body:    { size: 13, weight: 450, tracking: "0", lh: 1.5 },
  meta:    { size: 12, weight: 450, tracking: "0", lh: 1.45 },
  label:   { size: 12, weight: 600, tracking: "0.05em", lh: 1.3 },
  stat:    { size: 17, weight: 600, tracking: "-0.01em", lh: 1.2 },
  monoSm:  { size: 12, weight: 500, tracking: "0", lh: 1.4 },
} as const;

/** Chart text sizes. */
export const chartText = { axis: 11, tooltip: 12 } as const;

/** Legacy size aliases mapped onto the scale (meta · meta · body · title · display). */
export const fontSize = { xs: 12, sm: 12, md: 13, lg: 15, xl: 20 } as const;

/** Component sizes (px). Touch screens raise interactive targets to 44 px (workspace.css). */
export const size = { button: 32, buttonCompact: 28, chip: 24, input: 32, tableRow: 40, navItem: 36 } as const;

/** Group boxes: an uppercase label above a rounded box; rows inside are 32 px with hairlines. */
export const groupBox = {
  radius: 10,
  padding: "12px 14px",
  bgLight: "rgba(18,61,50,0.04)",
  bgDark: "rgba(255,255,255,0.06)",
  border: "rgba(18,61,50,0.08)",
  divider: "rgba(32,42,37,0.06)",
  rowH: 32,
  labelGap: 6,
  groupGap: 16,
} as const;

/**
 * The six UI surfaces (Design Update 5). Use only these; no per-page one-offs.
 *   raised  white → pale mint, 160°: important cards, key result groups, highlighted sections
 *   tint    very light mint → soft green: filter containers and form section groups
 *   float   translucent white with a green tint, blur ≤ 12 px: floating map panels and controls
 *   dock    forest → deep forest: the nav dock and the selected nav item
 *   primary emerald gradient: primary buttons only
 *   flat    plain white: dense tables, form inputs, data-heavy content
 * Gradients are soft and low-contrast (hierarchy, not decoration). Map markers stay flat.
 * Text on every surface passes WCAG AA (checked in /design, including float over imagery:
 * float never drops below 0.78 white, and falls back to solid without backdrop-filter, with
 * prefers-reduced-transparency and in print).
 */
export const surfaces = {
  raised: "linear-gradient(160deg, #FFFFFF 0%, #F1F8F3 100%)",
  tint: "linear-gradient(160deg, #F4F8F5 0%, #E9F4EC 100%)",
  float: "linear-gradient(160deg, rgba(255,255,255,0.86) 0%, rgba(241,248,243,0.78) 100%)",
  floatBlur: "blur(12px) saturate(140%)",
  /** Float over dark imagery (satellite basemap active): secondary text and emerald stay AA. */
  floatDense: "linear-gradient(160deg, rgba(255,255,255,0.97) 0%, rgba(241,248,243,0.96) 100%)",
  floatDenseEnd: "rgba(241,248,243,0.96)",
  dock: "linear-gradient(170deg, #17493B 0%, #123D32 45%, #0C2A22 100%)",
  // Top stop #1D8455 (spec #1F8A5A gives white text only 4.34:1; #1D8455 gives 4.68:1, bottom #18794E 5.41:1).
  primary: "linear-gradient(180deg, #1D8455 0%, #18794E 100%)",
  flat: "#FFFFFF",
  /** Solid end colours, for contrast checks and fallbacks. */
  raisedEnd: "#F1F8F3",
  tintEnd: "#E9F4EC",
  floatEnd: "rgba(241,248,243,0.78)",
  dockEnd: "#0D2E26",
} as const;

/** Legacy names used by existing CSS, now mapped onto the six surfaces above. */
export const surface = {
  panelBg: surfaces.float,
  panelBorder: "rgba(255,255,255,0.65)",
  panelShadow: "inset 0 1px 0 rgba(255,255,255,0.7), 0 1px 2px rgba(18,61,50,0.06), 0 12px 32px -8px rgba(18,61,50,0.18)",
  panelSolid: "#FFFFFF",
  dockBg: surfaces.dock,
  dockBorder: "rgba(221,243,229,0.10)",
  dockSolid: "#123D32",
  insetLight: "rgba(18,61,50,0.035)",
  insetDark: "rgba(255,255,255,0.06)",
  primaryBg: surfaces.primary,
  secondaryBg: "rgba(221,243,229,0.55)",
  headBand: "linear-gradient(180deg, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0.30) 100%)",
} as const;
/** Radii vary by role. */
export const radius = { control: 6, panel: 10, pill: 999 } as const;

export const shadow = {
  /** Floating elements only (panels, dock, menus): tight and subtle. */
  float: "0 1px 2px rgba(18,61,50,0.08), 0 4px 14px rgba(18,61,50,0.10)",
  /** Menus and popovers. */
  pop: "0 2px 4px rgba(18,61,50,0.10), 0 8px 24px rgba(18,61,50,0.12)",
} as const;

export const motion = { duration: "160ms", ease: "cubic-bezier(0.2, 0.8, 0.2, 1)" } as const;

/** Workspace furniture sizes; floating panels are kept inside these insets. */
export const layout = {
  commandBarH: 52,
  statusBarH: 26,
  toolDockH: 64,     // tool dock height + its gap above the status bar
  dockW: 64,         // collapsed nav dock (+ gap)
  gap: 12,
} as const;

// Toasts sit above everything, including fullscreen live navigation (13000) and page modals (12000).
export const z = { map: 0, panel: 1200, dock: 1300, commandBar: 1400, menu: 1500, modal: 2000, toast: 20000 } as const;

/** CSS custom properties generated from the tokens above. */
export function tokensCss(): string {
  const v: Record<string, string> = {};
  for (const [k, val] of Object.entries(color)) v[`--atlas-${kebab(k)}`] = val;
  for (const [fam, tones] of Object.entries(palette)) for (const [t, val] of Object.entries(tones)) v[`--atlas-${fam}-${t}`] = val;
  for (const [k, val] of Object.entries(chart)) v[`--atlas-c-${kebab(k)}`] = val;
  for (const [k, val] of Object.entries(classColor)) v[`--atlas-class-${kebab(k)}`] = val;
  for (const [k, val] of Object.entries(giColor)) v[`--atlas-gi-${k}`] = val;
  greenRamp.forEach((c, i) => { v[`--atlas-ramp-${i}`] = c; });
  for (const [k, val] of Object.entries(fontSize)) v[`--atlas-fs-${k}`] = `${val}px`;
  for (const [k, t] of Object.entries(typeScale)) {
    const n = kebab(k);
    v[`--atlas-t-${n}-size`] = `${t.size}px`;
    v[`--atlas-t-${n}-weight`] = String(t.weight);
    v[`--atlas-t-${n}-tracking`] = t.tracking;
    v[`--atlas-t-${n}-lh`] = String(t.lh);
  }
  for (const [k, val] of Object.entries(surface)) v[`--atlas-surface-${kebab(k)}`] = val;
  for (const [k, val] of Object.entries(surfaces)) v[`--atlas-s-${kebab(k)}`] = val;
  for (const [k, val] of Object.entries(size)) v[`--atlas-size-${kebab(k)}`] = `${val}px`;
  v["--atlas-box-r"] = `${groupBox.radius}px`;
  v["--atlas-box-pad"] = groupBox.padding;
  v["--atlas-box-bg"] = groupBox.bgLight;
  v["--atlas-box-bg-dark"] = groupBox.bgDark;
  v["--atlas-box-border"] = groupBox.border;
  v["--atlas-box-divider"] = groupBox.divider;
  v["--atlas-box-row-h"] = `${groupBox.rowH}px`;
  v["--atlas-chart-axis"] = `${chartText.axis}px`;
  v["--atlas-chart-tip"] = `${chartText.tooltip}px`;
  for (const [k, val] of Object.entries(radius)) v[`--atlas-r-${k}`] = `${val}px`;
  for (const [k, val] of Object.entries(shadow)) v[`--atlas-shadow-${k}`] = val;
  v["--atlas-dur"] = motion.duration;
  v["--atlas-ease"] = motion.ease;
  v["--atlas-safe-top"] = `${layout.commandBarH + layout.gap * 2}px`;
  v["--atlas-safe-bottom"] = `${layout.statusBarH + layout.toolDockH + layout.gap}px`;
  v["--atlas-safe-left"] = `${layout.dockW + layout.gap}px`;
  // Right column reserved for the map's zoom/north controls (36 px + gaps).
  v["--atlas-safe-right"] = `${36 + layout.gap * 2}px`;
  v["--atlas-gap"] = `${layout.gap}px`;
  v["--atlas-tray-h"] = "0px";   // set by the compare tray while it is open
  for (const [k, val] of Object.entries(z)) v[`--atlas-z-${kebab(k)}`] = String(val);
  const body = Object.entries(v).map(([k, val]) => `${k}:${val}`).join(";");
  return `:root{${body}}@media (prefers-reduced-motion: reduce){:root{--atlas-dur:0ms}}`;
}

function kebab(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
