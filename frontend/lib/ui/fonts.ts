import localFont from "next/font/local";

/**
 * Typefaces: Geist Sans and Geist Mono (the `geist` package, variable fonts), self-hosted by
 * next/font at build time: no runtime external requests.
 *
 * - Geist Sans: UI, headings and the ATLAS wordmark (variable weight 100–900, so the
 *   450 / 650 steps of the type scale render exactly).
 * - Geist Mono: numbers, IDs, coordinates, counts, units and map-marker numbers (tabular figures).
 *
 * Loaded from the package files with next/font/local so they keep the app's own CSS variables
 * on <html> (--atlas-font-sans / --atlas-font-mono), which CSS and lib/ui/tokens.ts resolve to.
 */
export const uiSans = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--atlas-font-sans",
  fallback: ["system-ui", "-apple-system", "Segoe UI", "sans-serif"],
});

export const uiMono = localFont({
  src: "../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--atlas-font-mono",
  fallback: ["ui-monospace", "Consolas", "monospace"],
});

/** The wordmark uses the UI face (class name only, no extra font file). */
export const brandFont = uiSans;
