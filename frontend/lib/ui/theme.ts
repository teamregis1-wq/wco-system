/**
 * Legacy style objects, now mapped onto the ATLAS tokens (lib/ui/tokens.ts).
 *
 * Pages and dialogs written before the redesign spread these objects into
 * inline styles. They keep their names, but no longer produce glass/blur,
 * gradients or soft glows: cards are white with a hairline border, popups
 * are solid with a tight shadow, the primary "gradient" is flat emerald.
 */
import type { CSSProperties } from "react";
import { color, radius, shadow } from "@/lib/ui/tokens";

export const GREEN = {
  deep: color.forest,
  brand: color.emerald,
  mid: color.emerald,
  bright: color.fresh,
  mint: color.mint,
};

/** Card / panel surface (in-flow: no shadow). */
export const glass: CSSProperties = {
  background: color.white,
  border: `1px solid ${color.line}`,
  boxShadow: "none",
};

/** Dense content surface. */
export const glassStrong: CSSProperties = { ...glass };

/** Floating popups and modals: solid, tight shadow. */
export const popup: CSSProperties = {
  background: color.white,
  border: `1px solid ${color.line}`,
  boxShadow: shadow.pop,
  borderRadius: radius.panel,
};

/** Inset tile inside a card. */
export const glassTile: CSSProperties = {
  background: color.surfaceAlt,
  border: `1px solid ${color.line}`,
  boxShadow: "none",
};

/** Formerly a gradient; kept as a name so existing buttons become flat emerald. */
export const greenGradient = color.emerald;
