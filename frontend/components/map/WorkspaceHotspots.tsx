"use client";

/**
 * The Gi* hotspot layer on the shared workspace map (GIS Explorer, Overview, Establishments,
 * Routes), drawn when "Colour by" is Hotspot (instead of the establishment-type markers).
 * Client-only: import with next/dynamic({ ssr: false }).
 *
 * Data: /establishments joined with /gis/hotspots (presentation only). Establishments
 * without Gi* output are not drawn. Selection is the workspace selection, so list cards,
 * the Inspector and the pinned card stay in sync. Label mode and "Show not significant"
 * come from the shared preferences (set in the GIS Explorer Layers panel).
 */
import { useMemo } from "react";
import { useEstablishments, useHotspots } from "@/lib/data";
import { usePrefs } from "@/lib/prefs";
import { hotspotKey } from "@/lib/map/hotspot";
import HotspotLayer from "@/components/map/HotspotLayer";
import type { HotspotDatum } from "@/components/map/HotspotCard";
import MapLayers from "@/components/workspace/MapLayers";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { Counts } from "@/components/workspace/EstablishmentMarkers";

export function useHotspotPoints(): HotspotDatum[] {
  const ests = useEstablishments();
  const hot = useHotspots();
  return useMemo(() => {
    const byId = new Map((hot.data ?? []).map(h => [h.establishment_id, h]));
    return (ests.data ?? []).map(e => {
      const h = byId.get(e.id);
      return { id: e.id, name: e.name, type: e.type, lat: e.latitude, lng: e.longitude,
               avgLiters: h ? h.avg_liters : null, z: h ? h.gi_star_z : null, category: h ? h.category : null };
    });
  }, [ests.data, hot.data]);
}

export default function WorkspaceHotspots({ onDetails, onRoute, routeLabel, onlyIds, publishCounts }: {
  onDetails?: (id: number) => void;
  onRoute?: (id: number) => void;
  /** Label of the card's route action (default "Plan a route"). */
  routeLabel?: string;
  /** Draw only these establishments (the module's filters); all when omitted. */
  onlyIds?: Set<number>;
  /** Report in-view / matching / total to the status bar (pages without their own count publisher). */
  publishCounts?: boolean;
}) {
  const { selectedId, select } = useWorkspace();
  const prefs = usePrefs();
  const all = useHotspotPoints();
  const points = useMemo(() => (onlyIds ? all.filter(p => onlyIds.has(p.id)) : all), [all, onlyIds]);
  // Count what is drawn: HotspotLayer skips sites without Gi* output and, unless shown, not-significant ones.
  const countPts = useMemo(() => points.filter(p => { const k = hotspotKey(p.category); return k && (prefs.hotspotShowNs || k !== "ns"); })
    .map(p => ({ latitude: p.lat, longitude: p.lng })), [points, prefs.hotspotShowNs]);
  return (
    <MapLayers>
      {publishCounts && <Counts points={countPts} total={all.length} />}
      <HotspotLayer points={points} showNs={prefs.hotspotShowNs} labelMode={prefs.hotspotLabel}
        selectedId={selectedId} onSelect={select} onDetails={onDetails} onRoute={onRoute} routeLabel={routeLabel} />
    </MapLayers>
  );
}
