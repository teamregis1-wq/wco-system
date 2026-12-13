"use client";

/**
 * Filter chips under the command bar (GIS Explorer). Every chip is a real filter:
 *   All · one class at a time · Hot spots (Gi* p < 0.05, unadjusted) · Missing data
 *   (no weekly records or no address). Counts are of all establishments.
 * Chips combine with the drawn-area filter; the class chips drive the same
 * class visibility as the Layers legend.
 */
import { useEffect, useMemo } from "react";
import { iconFor } from "@/lib/establishments/class-meta";
import { classColor, classLabel } from "@/lib/ui/tokens";
import { useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { useExplorerData } from "@/components/workspace/explorer/useExplorerData";
import { Filter } from "lucide-react";
import { FoldButton, FoldPill, useFold } from "@/components/ui/Fold";

export default function ChipRow() {
  const ex = useExplorer();
  const { points } = useExplorerData();
  const classes = Object.keys(classLabel);

  const n = useMemo(() => ({
    byClass: Object.fromEntries(classes.map(k => [k, points.filter(p => p.type === k).length])) as Record<string, number>,
    hot: points.filter(p => p.stats && (p.stats.category === "high" || p.stats.category === "medium")).length,
    missing: points.filter(p => !p.stats || !p.address?.trim()).length,
  }), [points, classes]);

  const onlyClass = classes.length - ex.hiddenClasses.size === 1 ? classes.find(k => !ex.hiddenClasses.has(k)) : null;
  const allOn = ex.hiddenClasses.size === 0 && ex.quick === "all";

  const showClass = (k: string) => {
    if (onlyClass === k) ex.setHiddenClasses([]);
    else ex.setHiddenClasses(classes.filter(c => c !== k));
  };

  // Floating panels start below the chip row while it is shown (desktop; phones use their own insets).
  const shown = points.length > 0;
  const [folded, setFolded] = useFold("explorer-chips", false);
  useEffect(() => {
    if (!shown || folded) return;
    const root = document.documentElement;
    root.style.setProperty("--atlas-safe-top", `${12 + 52 + 8 + 38 + 10}px`);
    window.dispatchEvent(new Event("resize"));
    return () => { root.style.removeProperty("--atlas-safe-top"); window.dispatchEvent(new Event("resize")); };
  }, [shown, folded]);

  if (!shown) return null;
  if (folded) {
    const active = !allOn;
    return <FoldPill label={active ? "Filters · on" : "Filters"} icon={Filter} onClick={() => setFolded(false)} className="ws-chiprow-pill" />;
  }
  return (
    <div className="atlas ws-chiprow" role="toolbar" aria-label="Filter establishments">
      <button type="button" className="atlas-chip" aria-pressed={allOn} title="All active establishments, with or without WCO records"
        onClick={() => { ex.setHiddenClasses([]); ex.setQuick("all"); }}>
        All <span className="atlas-chip__count">{points.length}</span>
      </button>
      {classes.map(k => {
        const Icon = iconFor(k);
        return (
          <button key={k} type="button" className="atlas-chip" aria-pressed={onlyClass === k} onClick={() => showClass(k)}
            title={`${n.byClass[k]} active ${classLabel[k]} establishments, with or without WCO records`}>
            <Icon size={16} strokeWidth={1.75} aria-hidden style={{ color: classColor[k] }} />
            {classLabel[k]} <span className="atlas-chip__count">{n.byClass[k]}</span>
          </button>
        );
      })}
      <button type="button" className="atlas-chip" aria-pressed={ex.quick === "hot"}
        title="Gi* hot spots at p < 0.05, unadjusted for multiple testing; each site's FDR p-value is in the Inspector" onClick={() => ex.setQuick(ex.quick === "hot" ? "all" : "hot")}>
        Hot spots, unadjusted <span className="atlas-chip__count">{n.hot}</span>
      </button>
      <button type="button" className="atlas-chip" aria-pressed={ex.quick === "missing"}
        title="No weekly WCO records, or no address" onClick={() => ex.setQuick(ex.quick === "missing" ? "all" : "missing")}>
        Missing data <span className="atlas-chip__count">{n.missing}</span>
      </button>
      <FoldButton label="Minimize filters" onClick={() => setFolded(true)} />
    </div>
  );
}
