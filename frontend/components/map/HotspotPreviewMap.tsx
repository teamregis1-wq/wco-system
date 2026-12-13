"use client";

/**
 * /design only: the Gi* hotspot layer on a live map with real data, so it can be
 * reviewed at zoom 13 / 15 / 17 before it is applied to the workspace maps.
 * Client-only (import with next/dynamic, ssr: false).
 */
import { BasemapTiles } from "@/components/map/BasemapTiles";
import { useEffect, useState } from "react";
import { MapContainer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import HotspotLayer, { type MarkerLabelMode } from "@/components/map/HotspotLayer";
import type { HotspotDatum } from "@/components/map/HotspotCard";
import { toast } from "@/components/layout/Toast";

const CENTER: [number, number] = [13.7565, 121.0583];

function ZoomTo({ zoom, center }: { zoom: number; center: [number, number] }) {
  const map = useMap();
  useEffect(() => { map.setView(center, zoom, { animate: false }); }, [map, zoom, center]);
  return null;
}

export default function HotspotPreviewMap({ points, zoom, labelMode, showNs, center = CENTER }: {
  points: HotspotDatum[]; zoom: number; labelMode: MarkerLabelMode; showNs: boolean; center?: [number, number];
}) {
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <MapContainer center={center} zoom={zoom} style={{ height: 460, width: "100%", borderRadius: 10 }} zoomControl attributionControl>
      <BasemapTiles />
      <ZoomTo zoom={zoom} center={center} />
      <HotspotLayer points={points} showNs={showNs} labelMode={labelMode} selectedId={selected} onSelect={setSelected}
        onDetails={id => toast(`Details opens the Inspector for #${id} in the workspace.`, "info")}
        onRoute={id => toast(`Route here opens route planning with #${id} in the workspace.`, "info")} />
    </MapContainer>
  );
}
