"use client";

/**
 * GIS Explorer map layers and tool interaction on the shared map (client-only).
 *
 * Layers: establishment-type markers (flat halo discs, filtered; in "Colour by: Hotspot" the
 * page draws the Gi* hotspot layer instead), KDE density,
 * selection/multi-selection highlights, drawn area, measurement, dropped pin,
 * and an in-map road route (fastest solid / shortest dashed).
 *
 * Tools (from the tool dock):
 *  select  click a marker (Shift-click adds/removes it from the multi-selection)
 *  pan     drag only; markers ignore clicks
 *  measure click points; double-click, Enter or Esc finishes; Backspace removes the last point
 *  pin     click to drop a pin
 *  area    polygon: click vertices, double-click / Enter / click the first vertex closes;
 *          rectangle: press and drag
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CircleMarker, Marker, Polygon, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L, { type LeafletMouseEvent } from "leaflet";
import { Heat } from "@/components/workspace/HeatLayer";
import { formatMeters, pathLengths, rectToPolygon, type LatLng } from "@/lib/map/geo-tools";
import { classColor, classLabel, color, giColor, hotspotPalette } from "@/lib/ui/tokens";
import { fmt } from "@/components/ui/Readout";
import { connectorsFor, routeLinesFor } from "@/components/routes/RouteChoiceCard";
import MapLayers from "@/components/workspace/MapLayers";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { useFilteredPoints } from "@/components/workspace/explorer/useFilteredPoints";
import type { ExplorerPoint } from "@/components/workspace/explorer/useExplorerData";
import LiveCollectors from "@/components/workspace/explorer/LiveCollectors";
import { useAuth } from "@/lib/auth-context";
import { useLocationConfig } from "@/lib/routing/useLocationSharing";
import { hotspotKey, typeStyle } from "@/lib/map/hotspot";
import { DISC_PANE, RING_PANE, ensurePanes } from "@/lib/map/flat-marker";
import { FlatMarker } from "@/components/map/FlatMarker";

export function markerFill(p: ExplorerPoint, mode: "class" | "gi"): string {
  if (mode === "gi") return p.stats ? giColor[p.stats.category] : color.muted;
  return classColor[p.type] ?? color.muted;
}

/** Layers panel "Markers" opacity, applied to both marker panes (type and hotspot layers). */
function MarkerOpacity({ value }: { value: number }) {
  const map = useMap();
  useEffect(() => {
    ensurePanes(map);
    const panes = [map.getPane(RING_PANE), map.getPane(DISC_PANE)];
    panes.forEach(p => { if (p) p.style.opacity = String(value); });
    return () => panes.forEach(p => { if (p) p.style.opacity = ""; });
  }, [map, value]);
  return null;
}

const ll = (e: LeafletMouseEvent): LatLng => ({ lat: e.latlng.lat, lng: e.latlng.lng });

const droppedPinIcon = L.divIcon({
  className: "ws-pin", iconSize: [22, 30], iconAnchor: [11, 29],
  html: `<svg width="22" height="30" viewBox="0 0 22 30" aria-hidden="true"><path d="M11 1C5.5 1 1 5.4 1 10.9 1 18.3 11 29 11 29s10-10.7 10-18.1C21 5.4 16.5 1 11 1z" fill="#B7791F" stroke="#fff" stroke-width="1.5"/><circle cx="11" cy="11" r="3.6" fill="#fff"/></svg>`,
});

/** Counts for the status bar, empty-map click handling, and the tools. */
function Interaction({ filtered, total }: { filtered: ExplorerPoint[]; total: number }) {
  const map = useMap();
  const { setCounts, select } = useWorkspace();
  const ex = useExplorer();
  const [hover, setHover] = useState<LatLng | null>(null);
  const rectStart = useRef<LatLng | null>(null);

  const update = useRef(() => {});
  update.current = () => {
    const b = map.getBounds();
    setCounts({ inView: filtered.filter(p => b.contains([p.latitude, p.longitude])).length,
                filtered: filtered.length, total });
  };
  useEffect(() => { update.current(); }, [filtered, total]);

  // Tool-dependent map behaviour.
  useEffect(() => {
    const el = map.getContainer();
    el.dataset.tool = ex.tool;
    const drawingTool = ex.tool === "measure" || ex.tool === "area";
    if (drawingTool) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
    if (ex.tool === "area" && ex.areaShape === "rectangle") map.dragging.disable(); else map.dragging.enable();
    return () => { map.doubleClickZoom.enable(); map.dragging.enable(); };
  }, [map, ex.tool, ex.areaShape]);

  function closePolygon(points: LatLng[]) {
    if (points.length < 3) return;
    ex.setArea(points);
    ex.setDrawing([]);
    ex.setTool("select");
  }

  // Keyboard for drawing tools (capture phase: before the panel Esc stack).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement)?.closest("input, textarea, select")) return;
      if (ex.tool === "measure" && ex.measure.length && !ex.measureDone) {
        if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); ex.setMeasureDone(true); }
        else if (e.key === "Backspace") { e.preventDefault(); ex.setMeasure(ex.measure.slice(0, -1)); }
      } else if (ex.tool === "area" && ex.drawing.length) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); ex.setDrawing([]); }
        else if (e.key === "Enter") { e.preventDefault(); closePolygon(ex.drawing); }
        else if (e.key === "Backspace") { e.preventDefault(); ex.setDrawing(ex.drawing.slice(0, -1)); }
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useMapEvents({
    moveend: () => update.current(),
    zoomend: () => update.current(),
    mousemove: e => { if (ex.tool === "measure" || ex.tool === "area") setHover(ll(e)); },
    mouseout: () => setHover(null),
    click: e => {
      const p = ll(e);
      // The two clicks of a double-click land on the same spot: ignore the repeat.
      const repeat = (pts: LatLng[]) => {
        const last = pts[pts.length - 1];
        return !!last && map.latLngToContainerPoint([last.lat, last.lng]).distanceTo(e.containerPoint) < 4;
      };
      if (ex.tool === "select") { select(null); return; }
      if (ex.tool === "measure") {
        if (ex.measureDone) { ex.setMeasure([p]); ex.setMeasureDone(false); }
        else if (!repeat(ex.measure)) ex.setMeasure([...ex.measure, p]);
      } else if (ex.tool === "pin") {
        ex.setPin(p);
        ex.setTool("select");
      } else if (ex.tool === "area" && ex.areaShape === "polygon") {
        const first = ex.drawing[0];
        if (first && ex.drawing.length >= 3 && map.latLngToContainerPoint(first).distanceTo(e.containerPoint) < 12) {
          closePolygon(ex.drawing);
        } else if (!repeat(ex.drawing)) ex.setDrawing([...ex.drawing, p]);
      }
    },
    dblclick: () => {
      if (ex.tool === "measure" && ex.measure.length >= 2) ex.setMeasureDone(true);
      if (ex.tool === "area" && ex.areaShape === "polygon") closePolygon(ex.drawing);
    },
    mousedown: e => {
      if (ex.tool === "area" && ex.areaShape === "rectangle") { rectStart.current = ll(e); ex.setDrawing([ll(e), ll(e)]); }
    },
    mouseup: e => {
      if (ex.tool === "area" && ex.areaShape === "rectangle" && rectStart.current) {
        const a = rectStart.current, b = ll(e);
        rectStart.current = null;
        if (map.latLngToContainerPoint(a).distanceTo(e.containerPoint) > 8) {
          ex.setArea(rectToPolygon(a, b));
          ex.setTool("select");
        }
        ex.setDrawing([]);
      }
    },
  });

  // Rectangle preview while dragging.
  useMapEvents({
    mousemove: e => {
      if (ex.tool === "area" && ex.areaShape === "rectangle" && rectStart.current) ex.setDrawing([rectStart.current, ll(e)]);
    },
  });

  const measureLine = ex.measure.length && !ex.measureDone && hover ? [...ex.measure, hover] : ex.measure;
  const { segments, total: totalM } = pathLengths(ex.measure);
  const drawLine = ex.areaShape === "polygon" && hover && ex.drawing.length ? [...ex.drawing, hover] : ex.drawing;

  return (
    <>
      {/* Measurement (STRAIGHT): line, vertices, per-segment labels. */}
      {measureLine.length >= 2 && (
        <Polyline positions={measureLine.map(p => [p.lat, p.lng])} interactive={false}
          pathOptions={{ color: color.ink, weight: 2.5, dashArray: "6 5", opacity: 0.9 }} />
      )}
      {ex.measure.map((p, i) => (
        <CircleMarker key={`m${i}`} center={[p.lat, p.lng]} radius={4} interactive={false}
          pathOptions={{ color: color.ink, weight: 2, fillColor: "#fff", fillOpacity: 1 }}>
          {i > 0 && (
            <Tooltip permanent direction="right" offset={[6, 0]} className="ws-measure-label">
              {formatMeters(segments[i - 1])}{i === ex.measure.length - 1 && ex.measure.length > 2 ? ` · Σ ${formatMeters(totalM)}` : ""}
            </Tooltip>
          )}
        </CircleMarker>
      ))}

      {/* Area being drawn */}
      {ex.areaShape === "polygon" && drawLine.length >= 2 && (
        <Polyline positions={drawLine.map(p => [p.lat, p.lng])} interactive={false}
          pathOptions={{ color: color.emerald, weight: 2, dashArray: "5 5" }} />
      )}
      {ex.areaShape === "polygon" && ex.drawing.map((p, i) => (
        <CircleMarker key={`d${i}`} center={[p.lat, p.lng]} radius={i === 0 ? 6 : 4} interactive={false}
          pathOptions={{ color: color.emerald, weight: 2, fillColor: "#fff", fillOpacity: 1 }} />
      ))}
      {ex.areaShape === "rectangle" && ex.drawing.length === 2 && (
        <Polygon positions={rectToPolygon(ex.drawing[0], ex.drawing[1]).map(p => [p.lat, p.lng])} interactive={false}
          pathOptions={{ color: color.emerald, weight: 2, dashArray: "5 5", fillOpacity: 0.08 }} />
      )}
    </>
  );
}

/** Fit to all establishments once per session, unless the URL or session already set a view. */
function FitOnce({ points, skip }: { points: ExplorerPoint[]; skip: boolean }) {
  const { fitBounds } = useWorkspace();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !points.length) return;
    done.current = true;
    let fitted = false;
    try { fitted = !!sessionStorage.getItem("atlas.explorer.fitted"); } catch { /* ignore */ }
    if (skip || fitted) return;
    fitBounds(points.map(p => [p.latitude, p.longitude]));
    try { sessionStorage.setItem("atlas.explorer.fitted", "1"); } catch { /* ignore */ }
  }, [points, fitBounds, skip]);
  return null;
}

export default function ExplorerLayers({ viewFromUrl }: { viewFromUrl: boolean }) {
  const { layers, markerColor, selectedId, select } = useWorkspace();
  const ex = useExplorer();
  const { all, filtered } = useFilteredPoints();
  const visible = (id: string) => layers.find(l => l.id === id)?.visible ?? false;
  const clickable = ex.tool === "select";
  const routeLines = routeLinesFor(ex.route?.data ?? null, ex.route?.choice ?? "fastest");
  const routeConnectors = connectorsFor(ex.route?.data ?? null);
  const { can } = useAuth();
  const sharingCfg = useLocationConfig();
  const showLive = visible("live") && can("location_view") && !!sharingCfg?.enabled;

  return (
    <MapLayers>
      <Interaction filtered={filtered} total={all.length} />
      <FitOnce points={all} skip={viewFromUrl} />
      {visible("heat") && <Heat opacity={ex.opacity.heat} />}

      {ex.area && (
        <Polygon positions={ex.area.map(p => [p.lat, p.lng])} interactive={false}
          pathOptions={{ color: color.emerald, weight: 2, fillColor: color.fresh, fillOpacity: ex.areaFilter ? 0.04 : 0.1 }} />
      )}

      {routeLines.map(r => (
        <Polyline key={r.id} positions={r.positions} interactive={false}
          pathOptions={{ color: color.emerald, weight: r.emphasis === "secondary" ? 4 : 6,
                         opacity: r.emphasis === "secondary" ? 0.45 : 0.95, dashArray: r.dashed ? "10 8" : undefined }} />
      ))}
      {routeConnectors.map((c, i) => (
        <Polyline key={`rc${i}`} positions={c} interactive={false}
          pathOptions={{ color: color.inkSoft, weight: 2.5, dashArray: "3 6" }} />
      ))}

      {/* "Colour by: Establishment type": flat 14 px discs in the type colour. In Hotspot mode the
          page draws the Gi* layer instead (never both). Selected / multi-selected = selected state. */}
      {visible("establishments") && markerColor === "class" && filtered.map(p => {
        const sel = p.id === selectedId || ex.multi.has(p.id);
        const key = hotspotKey(p.stats?.category);
        const pal = key ? hotspotPalette[key] : null;
        return (
          <FlatMarker key={`${p.id}-${clickable}`} position={[p.latitude, p.longitude]}
            interactive={clickable} title={p.name}
            style={typeStyle(p.type, { state: sel ? "selected" : "normal" })}
            onClick={e => {
              L.DomEvent.stopPropagation(e);
              if ((e.originalEvent as MouseEvent).shiftKey) ex.toggleMulti(p.id);
              else select(p.id);
            }}>
            {clickable && (
              <Tooltip direction="top">
                <span className="t-meta">Establishment type</span> {classLabel[p.type] ?? p.type}<br />
                <strong>{p.name}</strong> · {p.barangay ?? "—"}<br />
                {p.stats ? <>{fmt(p.stats.avg_liters, 1)} L/week mean</> : "No WCO records"}<br />
                <span className="t-meta">Hotspot score</span>{" "}
                {p.stats && pal ? <>
                  <span className="atlas-mono">{p.stats.gi_star_z.toFixed(2)}</span>{" "}
                  <span className="hs-chip" style={{ ["--hs-c" as string]: pal.color, ["--hs-ink" as string]: pal.ink } as CSSProperties}>{pal.label}</span>
                </> : "—"}
              </Tooltip>
            )}
          </FlatMarker>
        );
      })}
      <MarkerOpacity value={ex.opacity.markers} />
      {ex.pin && <Marker position={[ex.pin.lat, ex.pin.lng]} icon={droppedPinIcon} interactive={false} keyboard={false} />}
      {showLive && sharingCfg && <LiveCollectors intervalSeconds={sharingCfg.interval_seconds} />}
    </MapLayers>
  );
}
