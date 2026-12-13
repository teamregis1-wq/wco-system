"use client";

/**
 * Establishments passing the explorer filters: class visibility, the quick filter
 * (Gi* hot spots p < 0.05 / missing data = no weekly records or no address) and,
 * optionally, the drawn area.
 */
import { useMemo } from "react";
import { pointInPolygon } from "@/lib/map/geo-tools";
import { useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { useExplorerData, type ExplorerPoint } from "@/components/workspace/explorer/useExplorerData";

export function useFilteredPoints(): { all: ExplorerPoint[]; filtered: ExplorerPoint[]; inArea: ExplorerPoint[] } {
  const { points } = useExplorerData();
  const { hiddenClasses, area, areaFilter, quick } = useExplorer();
  return useMemo(() => {
    const inArea = area ? points.filter(p => pointInPolygon({ lat: p.latitude, lng: p.longitude }, area)) : [];
    const areaIds = new Set(inArea.map(p => p.id));
    const passQuick = (p: ExplorerPoint) =>
      quick === "hot" ? !!p.stats && (p.stats.category === "high" || p.stats.category === "medium")
      : quick === "missing" ? !p.stats || !p.address?.trim() : true;
    const filtered = points.filter(p => !hiddenClasses.has(p.type) && passQuick(p) && (!areaFilter || !area || areaIds.has(p.id)));
    return { all: points, filtered, inArea };
  }, [points, hiddenClasses, area, areaFilter, quick]);
}
