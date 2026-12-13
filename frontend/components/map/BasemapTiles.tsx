"use client";

/**
 * The active basemap's tile layer (lib/map/basemaps.ts) for any react-leaflet map, with the
 * provider's required attribution. Keyed by basemap id so the attribution switches with it.
 * Client-only (render inside a MapContainer).
 */
import { TileLayer, type TileLayerProps } from "react-leaflet";
import { tileProps, useBasemap } from "@/lib/map/basemaps";

export function BasemapTiles(props: Omit<Partial<TileLayerProps>, "url" | "attribution">) {
  const b = useBasemap();
  return <TileLayer key={b.id} {...tileProps(b)} {...props} />;
}
