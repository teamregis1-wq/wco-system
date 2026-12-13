import { Space_Grotesk } from "next/font/google";

/**
 * Display typeface of the public landing page only (headings and the wordmark there).
 * The signed-in workspace keeps Geist (lib/fonts.ts). Self-hosted by next/font at build time.
 */
export const landingFont = Space_Grotesk({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
  variable: "--wco-landing-font",
});
