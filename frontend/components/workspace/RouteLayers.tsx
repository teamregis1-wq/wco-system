"use client";

/**
 * Route Optimization layers on the shared workspace map. Client-only.
 *  - PointPin: a draggable start / depot pin; optionally a map click moves it.
 *  - PlannedRoute: OSRM road geometry (only road geometry is drawn, never a
 *    straight line), the depot, and numbered stops in visiting order.
 *  - CandidateDots: small muted dots for establishments a plan could have used but did not.
 */
import { visibleMapPadding } from "@/components/workspace/EstablishmentMarkers";
import { useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from "react";
import { CircleMarker, Marker, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { color } from "@/lib/ui/tokens";
import MapLayers from "@/components/workspace/MapLayers";

const pinIcon = (text: string, bg: string, size = 26) => L.divIcon({
  className: "ws-route-pin", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${bg};border:2px solid #fff;color:#fff;
    font:600 11px/1 var(--atlas-font-mono),ui-monospace,monospace;display:flex;align-items:center;justify-content:center;
    box-shadow:0 1px 4px rgba(18,61,50,.35);font-variant-numeric:tabular-nums">${text}</div>`,
});

const startIcon = L.divIcon({
  className: "ws-route-pin", iconSize: [22, 30], iconAnchor: [11, 29],
  html: `<svg width="22" height="30" viewBox="0 0 22 30" aria-hidden="true"><path d="M11 29c0 0 10-10.2 10-17.5C21 5.6 16.5 1 11 1S1 5.6 1 11.5C1 18.8 11 29 11 29z"
    fill="${color.forest}" stroke="#fff" stroke-width="2"/><circle cx="11" cy="11.5" r="3.6" fill="#fff"/></svg>`,
});

function Clicks({ onClick }: { onClick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: e => onClick(e.latlng.lat, e.latlng.lng) });
  return null;
}

export function PointPin({ point, label, onMove, clickToSet }: {
  point: { lat: number; lng: number } | null;
  label: string;
  onMove: (lat: number, lng: number, source: "click" | "drag") => void;
  /** A click on the map moves the pin. */
  clickToSet?: boolean;
}) {
  return (
    <MapLayers>
      {clickToSet && <Clicks onClick={(la, ln) => onMove(la, ln, "click")} />}
      {point && (
        <Marker position={[point.lat, point.lng]} icon={startIcon} draggable keyboard alt={label} zIndexOffset={2000}
          eventHandlers={{ dragend: e => { const p = (e.target as L.Marker).getLatLng(); onMove(p.lat, p.lng, "drag"); } }}>
          <Tooltip direction="top" offset={[0, -28]}>{label} · drag to move</Tooltip>
        </Marker>
      )}
    </MapLayers>
  );
}

interface Stop {
  stop_number: number; name: string; barangay: string | null; lat: number; lng: number;
  /** Extra tooltip line, e.g. the planned pickup (demand plan). */
  detail?: string;
}

function Fit({ points, fitKey }: { points: [number, number][]; fitKey: string }) {
  const map = useMap();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === fitKey || points.length < 2) return;
    last.current = fitKey;
    // Frame the route in the part of the map that panels leave visible: right of a left document panel,
    // above the legend / map dock in the bottom-left corner (Update 5: panels never cover the route).
    map.fitBounds(L.latLngBounds(points), { ...visibleMapPadding(), maxZoom: 16 });
  }, [fitKey, points, map]);
  return null;
}

/** Where along the drawn road (0–1 of its on-screen length) each stop is reached. Measured in layer pixels,
 *  the same units as the SVG path; stops are matched in visiting order, so a road that passes a later stop
 *  early (or comes back past an earlier one) still pairs each stop with its own visit. */
function stopFractions(map: L.Map, road: [number, number][], stops: Stop[]): number[] {
  const pts = road.map(([la, ln]) => map.latLngToLayerPoint([la, ln]));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = cum[cum.length - 1] || 1;
  let from = 0;
  return stops.map(s => {
    const p = map.latLngToLayerPoint([s.lat, s.lng]);
    let best = from, bd = Infinity;
    for (let i = from; i < pts.length; i++) { const d = pts[i].distanceTo(p); if (d < bd) { bd = d; best = i; } }
    from = best;
    return cum[best] / total;
  });
}

const DRAW_BEZIER = [0.33, 0, 0.15, 1] as const;
const DRAW_EASE = `cubic-bezier(${DRAW_BEZIER.join(", ")})`;
/** When (0–1 of the draw's duration) the eased line reaches a fraction of its length: DRAW_EASE inverted,
 *  so each stop pops as the line arrives at it. (y(s) is monotonic for y1 = 0, y2 = 1, so bisection holds.) */
function drawTimeAt(progress: number): number {
  const [x1, y1, x2, y2] = DRAW_BEZIER;
  const bez = (s: number, a: number, b: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (bez(mid, y1, y2) < progress) lo = mid; else hi = mid; }
  return bez((lo + hi) / 2, x1, x2);
}

/** The shared map prefers canvas, which has no element to animate. The route (line, flow, depot) is drawn on
 *  one SVG layer instead, shared by every planned route and kept for the map's lifetime (Map.remove() takes
 *  it down with the map). Geometry and styling are unchanged; only the drawing surface differs. */
let routeSvg: L.SVG | null = null;
function routeRenderer(): L.SVG {
  if (!routeSvg) routeSvg = L.svg({ padding: 0.3 });
  return routeSvg;
}

/**
 * The living map's route moment (presentation only): once the map has framed a new route, the road line
 * draws itself from the depot to the last stop, each stop pops in as the line reaches it, and a slow
 * flow then runs along the road in the direction of travel. A zoom during the draw shows the full line at
 * once. Reduced motion: the route simply appears (no draw, no flow).
 */
function useRouteDraw(line: RefObject<L.Polyline>, flow: RefObject<L.Polyline>, pins: MutableRefObject<(L.Marker | null)[]>,
                      roadNow: [number, number][] | null, stopsNow: Stop[], fitKey: string) {
  const map = useMap();
  const latest = useRef({ road: roadNow, stops: stopsNow });
  latest.current = { road: roadNow, stops: stopsNow };
  // Replays only for a new route (its key or its road), never on an ordinary re-render.
  const sig = roadNow ? `${roadNow.length}:${roadNow[0]}:${roadNow[roadNow.length - 1]}` : "";
  useEffect(() => {
    const { road, stops } = latest.current;
    const path = line.current?.getElement() as SVGPathElement | undefined;
    const flowEl = flow.current?.getElement() as SVGPathElement | undefined;
    const pinEls = () => pins.current.map(m => m?.getElement()?.firstElementChild as HTMLElement | null | undefined);
    if (!path || !road) return;
    flowEl?.setAttribute("data-on", "false");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || typeof path.animate !== "function") {
      flowEl?.setAttribute("data-on", "true");
      return;
    }
    // Hidden until the draw starts (the map may first fly to frame the route).
    const hideLen = path.getTotalLength();
    path.style.strokeDasharray = `${hideLen} ${hideLen}`;
    path.style.strokeDashoffset = String(hideLen);
    pinEls().forEach(el => { if (el) el.style.opacity = "0"; });

    let anim: Animation | null = null;
    let started = false;
    const reveal = () => {
      path.style.strokeDasharray = ""; path.style.strokeDashoffset = "";
      pinEls().forEach(el => { if (el) { el.style.opacity = ""; el.getAnimations().forEach(a => a.finish()); } });
      flowEl?.setAttribute("data-on", "true");
    };
    const start = () => {
      if (started) return;
      started = true;
      const len = path.getTotalLength();
      const ms = Math.round(Math.min(1800, Math.max(900, 700 + len * 0.6)));
      path.style.strokeDasharray = `${len} ${len}`;
      path.style.strokeDashoffset = String(len);
      anim = path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: ms, easing: DRAW_EASE, fill: "forwards" });
      const fr = stopFractions(map, road, stops);
      pinEls().forEach((el, i) => {
        if (!el) return;
        el.style.opacity = "";
        // The pop starts a beat before the line's tip arrives, so the pin is visibly there as it passes.
        const at = drawTimeAt(fr[i] ?? i / Math.max(1, stops.length)) * ms;
        el.animate([{ opacity: 0, transform: "scale(0.4)", offset: 0 }],
          { duration: 420, delay: Math.max(0, Math.round(at - 40)), easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" });
      });
      anim.finished.then(() => { anim?.cancel(); reveal(); }).catch(() => {});
    };
    const interrupt = () => { if (started) { anim?.cancel(); reveal(); } };
    // Start once the framing move (Fit, which may already be flying) settles; if nothing moves, start now.
    const busy = () => {
      const m = map as unknown as { _animatingZoom?: boolean; _panAnim?: { _inProgress?: boolean } };
      return !!m._animatingZoom || !!m._panAnim?._inProgress;
    };
    const t = window.setTimeout(() => { if (!busy()) start(); }, 160);
    const onEnd = () => { if (!started) window.setTimeout(start, 60); };
    map.on("moveend", onEnd);
    let zoomHooked = false;
    const hookZoom = window.setTimeout(() => { zoomHooked = true; map.on("zoomstart", interrupt); }, 600);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(hookZoom);
      map.off("moveend", onEnd);
      if (zoomHooked) map.off("zoomstart", interrupt);
      anim?.cancel();
      reveal();
    };
    // `sig` and fitKey identify the route; a new route replays the draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, sig, map]);
}

/** Runs the route draw from inside the map's context (PlannedRoute itself renders outside it; MapLayers
 *  portals its children into the map). Placed after the line, pins and Fit so their refs and the framing
 *  move exist when its effect runs. */
function RouteDraw({ line, flow, pins, road, stops, fitKey }: {
  line: RefObject<L.Polyline>; flow: RefObject<L.Polyline>; pins: MutableRefObject<(L.Marker | null)[]>;
  road: [number, number][] | null; stops: Stop[]; fitKey: string;
}) {
  useRouteDraw(line, flow, pins, road, stops, fitKey);
  return null;
}

export function PlannedRoute({ depot, depotName, stops, geometry, fitKey, showDepot = true }: {
  depot: { lat: number; lng: number };
  depotName: string;
  stops: Stop[];
  geometry?: [number, number][] | null;
  fitKey: string;
  /** False when a PointPin already marks the depot. */
  showDepot?: boolean;
}) {
  const road = geometry && geometry.length > 1 ? geometry : null;
  const pts = useMemo<[number, number][]>(() =>
    [[depot.lat, depot.lng] as [number, number], ...stops.map(s => [s.lat, s.lng] as [number, number]), ...(road ?? [])],
    [depot.lat, depot.lng, stops, road]);
  // One icon per stop, kept across renders: a new icon object would rebuild the pin mid-animation.
  const icons = useMemo(() => stops.map(s => pinIcon(String(s.stop_number), color.emerald)), [stops]);
  const line = useRef<L.Polyline>(null);
  const flow = useRef<L.Polyline>(null);
  const pins = useRef<(L.Marker | null)[]>([]);
  pins.current.length = stops.length;
  return (
    <MapLayers>
      {road && <Polyline ref={line} positions={road} interactive={false} renderer={routeRenderer()}
        pathOptions={{ color: color.emerald, weight: 5, opacity: 0.9, lineCap: "round", lineJoin: "round" }} />}
      {/* Direction of travel: a slow dotted flow on the road (styles/motion.css .lm-route-flow), after the draw.
          className is a constructor option: in pathOptions it would go through setStyle, which ignores it. */}
      {road && <Polyline ref={flow} positions={road} interactive={false} renderer={routeRenderer()} className="lm-route-flow"
        pathOptions={{ color: "#DDF3E5", weight: 2.5, opacity: 0.95, lineCap: "round", lineJoin: "round" }} />}
      {showDepot && (
        <CircleMarker center={[depot.lat, depot.lng]} radius={8} renderer={routeRenderer()}
          pathOptions={{ color: "#fff", weight: 2, fillColor: color.forest, fillOpacity: 1 }}>
          <Tooltip direction="top" offset={[0, -8]}>{depotName}</Tooltip>
        </CircleMarker>
      )}
      {stops.map((s, i) => (
        <Marker key={`${s.stop_number}-${s.lat}-${s.lng}`} ref={m => { pins.current[i] = m; }} position={[s.lat, s.lng]} icon={icons[i]}
          keyboard alt={`Stop ${s.stop_number}: ${s.name}`}>
          <Tooltip direction="top" offset={[0, -12]}><strong>#{s.stop_number} {s.name}</strong><br />{s.barangay ?? "—"}
            {s.detail && <><br />{s.detail}</>}</Tooltip>
        </Marker>
      ))}
      <Fit points={pts} fitKey={fitKey} />
      <RouteDraw line={line} flow={flow} pins={pins} road={road} stops={stops} fitKey={fitKey} />
    </MapLayers>
  );
}

/** Establishments the optimiser considered but did not choose: small, muted, unnumbered (no ranking). */
export function CandidateDots({ points }: {
  points: { id: number; name: string; lat: number; lng: number; detail: string }[];
}) {
  return (
    <MapLayers>
      {points.map(p => (
        <CircleMarker key={p.id} center={[p.lat, p.lng]} radius={4}
          pathOptions={{ color: "#fff", weight: 1, fillColor: color.muted, fillOpacity: 0.75 }}>
          <Tooltip direction="top" offset={[0, -4]}>{p.name}<br />{p.detail}</Tooltip>
        </CircleMarker>
      ))}
    </MapLayers>
  );
}

/** Wraps arbitrary react-leaflet children (e.g. CollectorMarkers) for the shared map. */
export function SharedMapLayers({ children }: { children: React.ReactNode }) {
  return <MapLayers>{children}</MapLayers>;
}
