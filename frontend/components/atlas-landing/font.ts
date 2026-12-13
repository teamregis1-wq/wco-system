import { Geologica } from "next/font/google";

/**
 * Display face of the public landing page only (headings, figures in the hero and section titles).
 * Text stays Geist and figures/provenance tags Geist Mono (lib/ui/fonts.ts, loaded on <html>).
 * Variable font, self-hosted by next/font at build time.
 */
export const displayFont = Geologica({
  subsets: ["latin"],
  display: "swap",
  variable: "--al-display",
});
