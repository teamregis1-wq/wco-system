"use client";

/**
 * Location picking on the SHARED workspace map for the Add / Edit establishment drawer
 * (client-only; import with next/dynamic({ ssr: false })). While `active`, a click on the map
 * sets the point and the cursor is a crosshair. The chosen point is drawn as the type's flat
 * halo marker (selected state) and the map pans to it when it is set from outside (search,
 * typed coordinates).
 */
import { useEffect, useRef } from "react";
import { useMap, useMapEvents } from "react-leaflet";
import MapLayers from "@/components/workspace/MapLayers";
import { FlatMarker } from "@/components/map/FlatMarker";
import { typeStyle } from "@/lib/map/hotspot";

function Picker({ active, point, type, onPick }: {
  active: boolean; point: { lat: number; lng: number } | null; type: string; onPick: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const lastFly = useRef<string>("");
  useEffect(() => {
    const el = map.getContainer();
    el.classList.toggle("ws-map--picking", active);
    return () => el.classList.remove("ws-map--picking");
  }, [map, active]);
  // Keep the chosen point in view (not on every click inside the view).
  useEffect(() => {
    if (!point) return;
    const key = `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
    if (key === lastFly.current) return;
    lastFly.current = key;
    if (!map.getBounds().pad(-0.1).contains([point.lat, point.lng])) {
      map.flyTo([point.lat, point.lng], Math.max(map.getZoom(), 16), { animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    }
  }, [map, point]);
  useMapEvents({ click: e => { if (active) { lastFly.current = `${e.latlng.lat.toFixed(6)},${e.latlng.lng.toFixed(6)}`; onPick(e.latlng.lat, e.latlng.lng); } } });
  return point ? <FlatMarker position={[point.lat, point.lng]} style={typeStyle(type, { state: "selected" })} interactive={false} zBase={9000} /> : null;
}

export default function PickLayer(props: Parameters<typeof Picker>[0]) {
  return <MapLayers><Picker {...props} /></MapLayers>;
}
