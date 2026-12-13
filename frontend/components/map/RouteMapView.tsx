"use client";

import { BasemapTiles } from "@/components/map/BasemapTiles";
import { useEffect, useState } from "react";
import { MapContainer, CircleMarker, Polyline, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { MapRouteLine } from "@/lib/routing/collector-types";
import { color as C, palette as P } from "@/lib/ui/tokens";

interface Stop {
  stop_number: number;
  name: string;
  barangay: string | null;
  lat: number;
  lng: number;
}

interface Props {
  depotLat: number;
  depotLng: number;
  depotName: string;
  stops: Stop[];
  /** Road geometry from OSRM: [[lat, lng], ...]. Only road geometry is ever drawn. */
  geometry?: [number, number][] | null;
  /** Several road routes at once (e.g. Fastest solid + Shortest dashed). Drawn instead of `geometry`. */
  routes?: MapRouteLine[];
  /** Short dashed pin ↔ road links, [[lat, lng], [lat, lng]]. */
  connectors?: [number, number][][];
  /** PDF copy: fitted to the whole route, no controls, numbered stops, fixed height. */
  printMode?: boolean;
  /** Called once the map tiles have loaded (used to start printing). */
  onReady?: () => void;
}

/** Re-measure the map after the container is resized (expand/collapse). */
function ResizeFix({ expanded }: { expanded: boolean }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 180);
    if (expanded) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    return () => clearTimeout(t);
  }, [expanded, map]);
  return null;
}

const ROAD = { color: C.emerald, weight: 4, opacity: 0.9 };

function lineStyle(r: MapRouteLine) {
  const secondary = r.emphasis === "secondary";
  return {
    color: r.color,
    weight: secondary ? 4 : 6,
    opacity: secondary ? 0.4 : 0.95,
    dashArray: r.dashed ? "10 8" : undefined,
    lineCap: "round" as const,
  };
}

function RouteLines({ routes, geometry, connectors }: {
  routes: MapRouteLine[]; geometry: [number, number][] | null; connectors: [number, number][][];
}) {
  // Secondary first so the chosen route is drawn on top.
  const ordered = [...routes].sort((a, b) => (a.emphasis === "secondary" ? -1 : 0) - (b.emphasis === "secondary" ? -1 : 0));
  return (
    <>
      {ordered.map(r => (
        <Polyline key={r.id} positions={r.positions} pathOptions={lineStyle(r)}>
          {r.label && <Tooltip sticky>{r.label}</Tooltip>}
        </Polyline>
      ))}
      {!routes.length && geometry && <Polyline positions={geometry} pathOptions={ROAD} />}
      {connectors.map((c, i) => (
        <Polyline key={`c${i}`} positions={c}
          pathOptions={{ color: C.inkSoft, weight: 2.5, opacity: 0.85, dashArray: "3 6" }} />
      ))}
    </>
  );
}

export default function RouteMapView({
  depotLat, depotLng, depotName, stops, geometry, routes = [], connectors = [], printMode = false, onReady,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  // Close the expanded view with Escape
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const roadPath = geometry && geometry.length > 1 ? geometry : null;
  const drawnRoutes = routes.filter(r => r.positions.length > 1);
  const hasRoad = !!roadPath || drawnRoutes.length > 0;

  const markerPts: [number, number][] = [[depotLat, depotLng], ...stops.map(s => [s.lat, s.lng] as [number, number])];
  const allLats = markerPts.map(p => p[0]);
  const allLngs = markerPts.map(p => p[1]);
  const centerLat = (Math.min(...allLats) + Math.max(...allLats)) / 2;
  const centerLng = (Math.min(...allLngs) + Math.max(...allLngs)) / 2;

  const statusText = !hasRoad
    ? "Road route unavailable: showing stops only (no straight-line path is drawn)"
    : drawnRoutes.length > 1
      ? "Road-following routes (OpenStreetMap via OSRM) · solid = fastest · dashed = shortest"
      : "Road-following path (OpenStreetMap via OSRM)";

  if (printMode) {
    const pts = [...markerPts, ...(roadPath ?? []), ...drawnRoutes.flatMap(r => r.positions)];
    const lats = pts.map(p => p[0]), lngs = pts.map(p => p[1]);
    return (
      <div style={{ border: `1px solid ${C.line}`, borderRadius: 8, overflow: "hidden" }}>
        <div style={{ height: "3.5in" }}>
          <MapContainer
            bounds={[[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]]}
            boundsOptions={{ padding: [24, 24] }}
            style={{ height: "100%", width: "100%" }}
            zoomControl={false} dragging={false} scrollWheelZoom={false} doubleClickZoom={false}
            touchZoom={false} keyboard={false} fadeAnimation={false} zoomAnimation={false}
          >
            <BasemapTiles
              eventHandlers={onReady ? { load: onReady } : undefined}
            />
            <RouteLines routes={drawnRoutes} geometry={roadPath} connectors={connectors} />
            <CircleMarker center={[depotLat, depotLng]} radius={9}
              pathOptions={{ fillColor: C.emerald, color: "white", weight: 2, fillOpacity: 1 }}>
              <Tooltip permanent direction="top" offset={[0, -10]}>
                <span style={{ fontSize: 10, fontWeight: 700 }}>{depotName}</span>
              </Tooltip>
            </CircleMarker>
            {stops.map(s => (
              <CircleMarker key={s.stop_number} center={[s.lat, s.lng]} radius={8}
                pathOptions={{ fillColor: C.info, color: "white", weight: 2, fillOpacity: 1 }}>
                <Tooltip permanent direction="right" offset={[8, 0]} className="wco-stop-label">
                  <span style={{ fontSize: 10, fontWeight: 800 }}>{s.stop_number}</span>
                </Tooltip>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
        <div style={{ padding: "4px 10px", fontSize: 12, color: hasRoad ? P.grove[800] : C.amberInk,
                      background: hasRoad ? P.grove[50] : C.amberBg, borderTop: `1px solid ${C.line}` }}>
          {statusText}
          {" · numbers = stop order · Map data © OpenStreetMap contributors"}
        </div>
      </div>
    );
  }

  const wrapperStyle: React.CSSProperties = expanded
    ? {
        position: "fixed", inset: 20, zIndex: 12000,
        background: "white", borderRadius: 10, padding: 12,
        boxShadow: "0 12px 48px rgba(0,0,0,0.35)",
        display: "flex", flexDirection: "column",
      }
    : {
        borderRadius: 10, overflow: "hidden",
        border: `1px solid ${C.line}`, marginBottom: 14,
      };

  return (
    <>
      {expanded && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 11999, background: "rgba(15,23,42,0.45)" }}
          onClick={() => setExpanded(false)}
        />
      )}

      <div style={wrapperStyle}>
        {/* Map — sized by this wrapper; MapContainer props are immutable after mount */}
        <div style={{
          position: "relative",
          flex: expanded ? 1 : undefined,
          height: expanded ? "auto" : 320,
          minHeight: expanded ? 0 : 320,
          borderRadius: expanded ? 12 : 0,
          overflow: "hidden",
        }}>
          <MapContainer
            center={[centerLat, centerLng]}
            zoom={13}
            style={{ height: "100%", width: "100%" }}
            scrollWheelZoom={false}
          >
            <BasemapTiles
            />
            <ResizeFix expanded={expanded} />

            {/* Road-following lines only (OSRM). Without road geometry nothing is drawn. */}
            <RouteLines routes={drawnRoutes} geometry={roadPath} connectors={connectors} />

            {/* Depot marker */}
            <CircleMarker
              center={[depotLat, depotLng]}
              radius={10}
              pathOptions={{ fillColor: C.emerald, color: "white", weight: 2, fillOpacity: 1 }}
            >
              <Tooltip permanent direction="top" offset={[0, -12]}>
                <span style={{ fontSize: 11, fontWeight: 700 }}>{depotName}</span>
              </Tooltip>
            </CircleMarker>

            {/* Stop markers */}
            {stops.map(s => (
              <CircleMarker
                key={s.stop_number}
                center={[s.lat, s.lng]}
                radius={9}
                pathOptions={{ fillColor: C.info, color: "white", weight: 2, fillOpacity: 1 }}
              >
                <Tooltip direction="top" offset={[0, -10]}>
                  <div style={{ fontSize: 11 }}>
                    <strong>#{s.stop_number} {s.name}</strong><br />
                    {s.barangay ?? "—"}
                  </div>
                </Tooltip>
              </CircleMarker>
            ))}
          </MapContainer>

          {/* Expand / collapse control */}
          <button
            type="button"
            className="route-noprint"
            onClick={() => setExpanded(v => !v)}
            title={expanded ? "Collapse map" : "Expand map"}
            style={{
              position: "absolute", top: 10, right: 10, zIndex: 1100,
              fontSize: 12, fontWeight: 600, padding: "6px 12px", borderRadius: 8,
              border: `1px solid ${C.line}`, background: "white", color: C.ink,
              cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            }}
          >
            {expanded ? "Close" : "Expand"}
          </button>
        </div>

        {/* Road-following indicator */}
        <div style={{
          padding: "5px 12px", background: hasRoad ? P.grove[50] : C.amberBg,
          borderTop: `1px solid ${hasRoad ? P.grove[200] : P.amber[200]}`,
          fontSize: 12, color: hasRoad ? P.grove[800] : C.amberInk, fontWeight: 600,
          borderRadius: expanded ? "0 0 10px 10px" : 0, marginTop: expanded ? 8 : 0,
        }}>
          {statusText}
          {expanded && <span style={{ marginLeft: 10, color: C.inkSoft, fontWeight: 500 }}>Press Esc or Close to return</span>}
        </div>
      </div>
    </>
  );
}
