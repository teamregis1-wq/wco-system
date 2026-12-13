"use client";

/**
 * GIS Explorer data: every active establishment (/establishments) joined with
 * its Gi* result and mean weekly WCO (/gis/hotspots). Establishments without
 * WCO records have no hotspot entry: they are kept, with `stats: null`.
 */
import { useMemo } from "react";
import { useEstablishments, useHotspots, type EstablishmentRow, type HotspotRow } from "@/lib/data";

export interface ExplorerPoint extends EstablishmentRow {
  stats: HotspotRow | null;
}

export function useExplorerData() {
  const est = useEstablishments();
  const hot = useHotspots();
  const points = useMemo<ExplorerPoint[]>(() => {
    if (!est.data) return [];
    const byId = new Map((hot.data ?? []).map(h => [h.establishment_id, h]));
    return est.data.map(e => ({ ...e, stats: byId.get(e.id) ?? null }));
  }, [est.data, hot.data]);

  return {
    points,
    loading: est.loading || hot.loading,
    error: est.error ?? hot.error,
    reload: () => { est.reload(); hot.reload(); },
  };
}
