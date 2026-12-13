"use client";

/**
 * The existing KDE density surface (/gis/kde) as an image overlay on the shared
 * map, coloured with the ATLAS heat ramp. Client-only. Must be rendered inside
 * <MapLayers> (or pass `standalone` to wrap itself).
 */
import { useMemo } from "react";
import { ImageOverlay } from "react-leaflet";
import { atlasHeat, gridToDataUrl } from "@/lib/map/kde";
import { useKde } from "@/lib/data";
import MapLayers from "@/components/workspace/MapLayers";

export function Heat({ opacity }: { opacity: number }) {
  const { data } = useKde(true);
  const url = useMemo(() => (data?.grid?.length ? gridToDataUrl(data.grid, atlasHeat) : ""), [data]);
  if (!data || !url) return null;
  return <ImageOverlay url={url} opacity={opacity} interactive={false}
    bounds={[[data.lat_min, data.lng_min], [data.lat_max, data.lng_max]]} />;
}

export default function HeatLayer({ opacity = 0.7 }: { opacity?: number }) {
  return <MapLayers><Heat opacity={opacity} /></MapLayers>;
}
