/**
 * Shared chart gradients (palette tones only). Call `chartDefs()` as a direct child of a Recharts
 * chart: it returns a plain <defs> element, which Recharts renders as-is. Then use `G.*` as fills.
 * Ids repeat across charts on one page; every copy is identical, so whichever the browser uses is right.
 */
import { palette } from "@/lib/ui/tokens";

export const G = {
  /** Bars: fresh grove at the top deepening to emerald. */
  grove: "url(#atlas-g-grove)",
  /** Area under a recorded series. */
  groveArea: "url(#atlas-g-grove-area)",
  /** Band under a forecast series. */
  amberArea: "url(#atlas-g-amber-area)",
  /** Bars for a secondary (comparison) measure. */
  soft: "url(#atlas-g-soft)",
} as const;

export function chartDefs() {
  return (
    <defs>
      <linearGradient id="atlas-g-grove" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={palette.grove[400]} />
        <stop offset="1" stopColor={palette.grove[700]} />
      </linearGradient>
      <linearGradient id="atlas-g-grove-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={palette.grove[500]} stopOpacity={0.3} />
        <stop offset="1" stopColor={palette.grove[500]} stopOpacity={0.02} />
      </linearGradient>
      <linearGradient id="atlas-g-amber-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={palette.amber[400]} stopOpacity={0.3} />
        <stop offset="1" stopColor={palette.amber[400]} stopOpacity={0.02} />
      </linearGradient>
      <linearGradient id="atlas-g-soft" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={palette.grove[200]} />
        <stop offset="1" stopColor={palette.grove[300]} />
      </linearGradient>
    </defs>
  );
}
