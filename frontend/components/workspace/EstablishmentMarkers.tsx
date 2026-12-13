"use client";

/**
 * Establishment markers on the shared workspace map, for modules other than
 * the GIS Explorer ("Colour by: Establishment type"). Client-only.
 * Flat halo discs in the type colour; the active and highlighted ids use the selected
 * state (disc 1.25, stronger rings, raised), filtered-out ones the dimmed state.
 * Reports in-view / filtered / total counts to the status bar.
 */
import { useEffect, useRef } from "react";
import { Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { typeStyle } from "@/lib/map/hotspot";
import { classLabel } from "@/lib/ui/tokens";
import { FlatMarker } from "@/components/map/FlatMarker";
import MapLayers from "@/components/workspace/MapLayers";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

export interface MarkerPoint {
  id: number; name: string; type: string; latitude: number; longitude: number;
  barangay: string | null; detail?: string; dim?: boolean;
  /** Marker radius in px (proportional symbols); default 6. */
  r?: number;
}

/** Publishes in-view / matching / total to the status bar. Dimmed (filtered-out) points do not count as matching. */
export function Counts({ points, total }: { points: { latitude: number; longitude: number; dim?: boolean }[]; total: number }) {
  const map = useMap();
  const { setCounts } = useWorkspace();
  const update = useRef(() => {});
  const lastSent = useRef("");
  update.current = () => {
    const b = map.getBounds();
    const shown = points.filter(p => !p.dim);
    const next = { inView: shown.filter(p => b.contains([p.latitude, p.longitude])).length, filtered: shown.length, total };
    // Only publish real changes: a new counts object re-renders every module using the
    // workspace context, and an unconditional update here can loop forever (which starves
    // Next.js link navigation, so the dock stops responding).
    const key = `${next.inView}|${next.filtered}|${next.total}`;
    if (key === lastSent.current) return;
    lastSent.current = key;
    setCounts(next);
  };
  useMapEvents({ moveend: () => update.current(), zoomend: () => update.current() });
  useEffect(() => { update.current(); }, [points, total]);
  useEffect(() => () => { lastSent.current = ""; setCounts(null); }, [setCounts]);
  return null;
}

export default function EstablishmentMarkers({ points, total, highlighted, activeId, onPick, fitKey, fitOnMount, onHover }: {
  points: MarkerPoint[];
  total: number;
  highlighted?: Set<number>;
  activeId?: number | null;
  onPick: (id: number) => void;
  /** Hover sync with a list (marker hovered → id; left → null). */
  onHover?: (id: number | null) => void;
  /** Changing this fits the map to the points (e.g. after a filter change). */
  fitKey?: string;
  /** Also fit on first render (into the area beside a document panel). */
  fitOnMount?: boolean;
}) {
  return (
    <MapLayers>
      <Counts points={points} total={total} />
      {fitKey !== undefined && <Fit points={points} fitKey={fitKey} fitOnMount={fitOnMount} cover={docPanelCover} />}
      {points.map(p => {
        const state = p.id === activeId || highlighted?.has(p.id) ? "selected" : p.dim ? "dimmed" : "normal";
        return (
          <FlatMarker key={p.id} position={[p.latitude, p.longitude]} title={p.name}
            // Proportional symbols: 2r px at zoom ≥ 16 (k = 2r / 14), scaled down with the zoom like every marker.
            style={typeStyle(p.type, { state, ...(p.r ? { k: Math.round((2 * p.r / 14) * 20) / 20 } : null) })}
            zBase={p.r ? -Math.round(p.r) : 0}
            onClick={e => { L.DomEvent.stopPropagation(e); onPick(p.id); }}
            onHover={onHover ? on => onHover(on ? p.id : null) : undefined}>
            <Tooltip direction="top">
              <span className="t-meta">Establishment type</span> {classLabel[p.type] ?? p.type}<br />
              <strong>{p.name}</strong> · {p.barangay ?? "—"}
              {p.detail && <><br />{p.detail}</>}
            </Tooltip>
          </FlatMarker>
        );
      })}
    </MapLayers>
  );
}

function Fit({ points, fitKey, fitOnMount, cover }: { points: MarkerPoint[]; fitKey: string; fitOnMount?: boolean; cover?: () => number }) {
  const map = useMap();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === fitKey || !points.length) return;
    const first = last.current === null;
    last.current = fitKey;
    if (first && !fitOnMount) return;     // keep the view the user arrived with
    // Fit into the part of the map a left-hand document panel leaves visible (on phones: above the bottom sheet).
    const bounds = L.latLngBounds(points.map(p => [p.latitude, p.longitude] as [number, number]));
    if (window.matchMedia("(max-width: 767px)").matches) { map.fitBounds(bounds, { ...visibleMapPadding(), maxZoom: 16 }); return; }
    const left = Math.min(cover?.() ?? 0, map.getSize().x * 0.7);
    map.fitBounds(bounds, { paddingTopLeft: [left + 40, 80], paddingBottomRight: [70, 60], maxZoom: 16 });
  }, [fitKey, points, map, fitOnMount, cover]);
  return null;
}

/**
 * fitBounds padding that keeps the fitted features in the part of the map nothing covers:
 * right of a left document panel, above the bottom sheets (Overview summary, a full-width
 * route card) and left of anything on the right (map controls column, legend card, route card).
 */
export function visibleMapPadding(): { paddingTopLeft: [number, number]; paddingBottomRight: [number, number] } {
  const phone = window.matchMedia("(max-width: 767px)").matches;
  const W = window.innerWidth, H = window.innerHeight;
  if (phone) {
    // Keep the features above whatever sheet sits along the bottom (summary, document panel, tab bar).
    let bottom = 0;
    for (const sel of [".ws-summary", ".ws-strip", ".ws-doc", ".ws-dock"]) {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      if (r && r.width && r.top > H * 0.3) bottom = Math.max(bottom, H - r.top);
    }
    return { paddingTopLeft: [24, 80], paddingBottomRight: [24, Math.max(120, Math.min(bottom + 16, H * 0.6))] };
  }
  const left = Math.min(docPanelCover(), W * 0.7);
  let bottomUi = 0, rightUi = 70;
  for (const sel of [".ws-legend", ".ws-mapdock", ".ws-strip", ".ws-summary"]) {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    if (!r || !r.width) continue;
    if (r.left > W * 0.55) rightUi = Math.max(rightUi, W - r.left + 24);   // a column or card on the right
    else bottomUi = Math.max(bottomUi, H - r.top);                         // a sheet along the bottom
  }
  return { paddingTopLeft: [left + 40, 90],
           paddingBottomRight: [Math.min(rightUi, W * 0.4), Math.max(80, Math.min(bottomUi + 16, H * 0.45))] };
}

/** Width in px of the left document panel (split / side / wide) over the map, 0 on phones and in full mode. */
export function docPanelCover(): number {
  if (window.matchMedia("(max-width: 767px)").matches) return 0;
  const doc = document.querySelector<HTMLElement>(".ws-doc:not([data-mode='full'])");
  return doc ? doc.getBoundingClientRect().right : 0;
}
