"use client";

/**
 * Map layers for the Collector Finder, rendered INSIDE LocationPicker's map:
 * the search radius, one numbered pin per ranked establishment (numbers match
 * the ranked list), and the road route to the selected establishment.
 * Client-only (Leaflet touches `window`), so import it with next/dynamic.
 */
import { visibleMapPadding } from "@/components/workspace/EstablishmentMarkers";
import { useEffect, useMemo, useRef } from "react";
import { Circle, Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import type { CollectorRankingResult, MapRouteLine } from "@/lib/routing/collector-types";

type PinState = "default" | "selected" | "checked";

const PIN: Record<PinState, { bg: string; ring: string; size: number }> = {
  // Same colours as the ranked-list badges: emerald, forest when in the trip, amber when selected.
  default:  { bg: "#18794E", ring: "#ffffff", size: 26 },
  checked:  { bg: "#123D32", ring: "#ffffff", size: 28 },
  selected: { bg: "#B7791F", ring: "#ffffff", size: 32 },
};

function pinIcon(rank: number, state: PinState): L.DivIcon {
  const p = PIN[state];
  return L.divIcon({
    className: "wco-rank-pin",
    iconSize: [p.size, p.size],
    iconAnchor: [p.size / 2, p.size / 2],
    html: `<div style="width:${p.size}px;height:${p.size}px;border-radius:50%;background:${p.bg};
      border:2px solid ${p.ring};color:#fff;font:600 ${state === "selected" ? 13 : 12}px/1 var(--atlas-font-mono),ui-monospace,monospace;
      display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(18,61,50,.35);font-variant-numeric:tabular-nums">${rank}</div>`,
  });
}

/** Fit the view to origin + results whenever `fitKey` changes (not on every drag). */
function FitResults({ fitKey, points }: { fitKey: number; points: [number, number][] }) {
  const map = useMap();
  const last = useRef(-1);
  useEffect(() => {
    if (fitKey === last.current || points.length < 2) return;
    last.current = fitKey;
    map.fitBounds(L.latLngBounds(points), { ...visibleMapPadding(), maxZoom: 16 });
  }, [fitKey, points, map]);
  return null;
}

interface Props {
  origin: { lat: number; lng: number } | null;
  radiusKm: number;
  results: CollectorRankingResult[];
  selectedId: number | null;
  checkedIds: Set<number>;
  onSelect: (id: number) => void;
  /** Road routes to the selected establishment (Fastest / Shortest). Road geometry only. */
  routeLines?: MapRouteLine[];
  /** Dashed pin ↔ road links, [[lat, lng], [lat, lng]]. */
  connectors?: [number, number][][];
  fitKey: number;
}

export default function CollectorMarkers({
  origin, radiusKm, results, selectedId, checkedIds, onSelect, routeLines = [], connectors = [], fitKey,
}: Props) {
  const points = useMemo<[number, number][]>(
    () => (origin ? [[origin.lat, origin.lng] as [number, number]] : [])
      .concat(results.map(r => [r.lat, r.lng] as [number, number])),
    [origin, results]);

  // Dimmed option first, so the chosen route is drawn on top.
  const lines = [...routeLines].filter(l => l.positions.length > 1)
    .sort((a, b) => (a.emphasis === "secondary" ? -1 : 0) - (b.emphasis === "secondary" ? -1 : 0));

  return (
    <>
      {origin && (
        <Circle center={[origin.lat, origin.lng]} radius={radiusKm * 1000}
          pathOptions={{ color: "#18794E", weight: 1.5, dashArray: "6 6", fillColor: "#39A96B", fillOpacity: 0.06 }}
          interactive={false} />
      )}

      {lines.map(l => (
        <Polyline key={l.id} positions={l.positions} pathOptions={{
          color: l.color, weight: l.emphasis === "secondary" ? 4 : 6,
          opacity: l.emphasis === "secondary" ? 0.4 : 0.95,
          dashArray: l.dashed ? "10 8" : undefined, lineCap: "round",
        }} />
      ))}
      {connectors.map((c, i) => (
        <Polyline key={`conn${i}`} positions={c}
          pathOptions={{ color: "#4F5D55", weight: 2.5, opacity: 0.85, dashArray: "3 6" }} />
      ))}

      {/* Draw the selected pin last so it sits on top. */}
      {[...results].sort((a, b) => (a.establishment_id === selectedId ? 1 : 0) - (b.establishment_id === selectedId ? 1 : 0))
        .map(r => {
          const state: PinState = r.establishment_id === selectedId ? "selected"
            : checkedIds.has(r.establishment_id) ? "checked" : "default";
          return (
            <Marker key={`${r.establishment_id}-${r.rank}-${state}`} position={[r.lat, r.lng]}
              icon={pinIcon(r.rank, state)} zIndexOffset={state === "selected" ? 1000 : -r.rank}
              eventHandlers={{ click: () => onSelect(r.establishment_id) }}
              keyboard alt={`#${r.rank} ${r.name}`}>
              <Tooltip direction="top" offset={[0, -14]}>
                <div style={{ fontSize: 11 }}>
                  <strong>#{r.rank} {r.name}</strong><br />
                  {r.wco_liters.toLocaleString(undefined, { maximumFractionDigits: 1 })} L · {r.road_distance_km.toFixed(2)} km
                </div>
              </Tooltip>
            </Marker>
          );
        })}

      <FitResults fitKey={fitKey} points={points} />
    </>
  );
}
