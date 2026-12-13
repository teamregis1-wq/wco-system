import type { Metadata, Viewport } from "next";
import "@/styles/globals.css";
import "@/styles/atlas-ui.css";
import Providers from "./providers";
import { uiMono, uiSans } from "@/lib/ui/fonts";
import { tokensCss } from "@/lib/ui/tokens";

export const metadata: Metadata = {
  title: "WCO Atlas — Waste Cooking Oil Predictive Mapping · Batangas City",
  description:
    "Map, forecast, and collect waste cooking oil across Batangas City — LSTM forecasting, Gi* hotspot analysis, and road-accurate collection routes.",
};

/** viewport-fit=cover lets the phone layout use the iPhone safe-area insets (styles/responsive.css). */
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Font variables (--atlas-font-sans / --atlas-font-mono) are available everywhere;
    // only elements inside `.atlas` (the redesigned UI) use them by default.
    <html lang="en" className={`${uiSans.variable} ${uiMono.variable}`}>
      <head>
        {/* Design tokens (lib/ui/tokens.ts) as CSS custom properties. */}
        <style id="atlas-tokens" dangerouslySetInnerHTML={{ __html: tokensCss() }} />
      </head>
      <body style={{ margin: 0, padding: 0 }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
