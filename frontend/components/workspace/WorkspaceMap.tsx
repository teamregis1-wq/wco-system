"use client";

/**
 * The ONE Leaflet map of the workspace. Mounted by app/(workspace)/layout.tsx,
 * so it survives navigation between workspace modules (no remount, same view).
 * Client-only: import with next/dynamic({ ssr: false }).
 *
 * Cartographic furniture: zoom buttons, north indicator, metric scale bar,
 * OpenStreetMap attribution. Cursor and view are published to lib/map/map-stores
 * for the status bar. The view is also kept in sessionStorage for reloads.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Check, LocateFixed, Maximize, Minus, Navigation2, Plus } from "lucide-react";
import { useEstablishments, useHotspots } from "@/lib/data";
import { ColourBy, HotspotLegend, TypeLegend } from "@/components/map/HotspotLegend";
import { ensurePanes } from "@/lib/map/flat-marker";
import { enableLivingMap } from "@/lib/map/living-map";
import { GI_PARAMS_NOTE } from "@/lib/map/hotspot";
import { InfoTip } from "@/components/ui/InfoTip";
import { OPEN_LAYERS_EVENT } from "@/lib/map/map-pdf";
import { ICON } from "@/components/ui/icon";
import { cursorStore, metersPerPixel, viewStore } from "@/lib/map/map-stores";
import { getPrefs, setPrefs, usePrefs } from "@/lib/prefs";
import { ENABLED_BASEMAPS, basemapById, tileProps } from "@/lib/map/basemaps";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { FoldButton, FoldPill, useFold } from "@/components/ui/Fold";
import { classColor, giColor } from "@/lib/ui/tokens";

const DEFAULT_VIEW = { lat: 13.7565, lng: 121.0583, zoom: 13 };
const VIEW_KEY = "atlas.view";

function initialView() {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? "null");
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom)) return v as typeof DEFAULT_VIEW;
  } catch { /* ignore */ }
  return getPrefs().startView ?? DEFAULT_VIEW;      // Settings → start view
}

function publishView(map: L.Map) {
  const c = map.getCenter();
  const z = map.getZoom();
  viewStore.set({ lat: c.lat, lng: c.lng, zoom: z, metersPerPixel: metersPerPixel(c.lat, z) });
  try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, zoom: z })); } catch { /* ignore */ }
}

/** Hands the map to the workspace context and wires cursor/view publishing. */
function Bridge() {
  const map = useMap();
  const { setMap } = useWorkspace();
  useEffect(() => {
    ensurePanes(map);          // flat halo markers: ring pane under the disc pane
    // The living map: markers settle in, re-colour in place and fade out on data changes (presentation only).
    const stopLiving = enableLivingMap(map);
    setMap(map);
    publishView(map);
    // Bottom-right, above the attribution: the bottom-left corner holds the layer tile and zoom pill.
    const scale = L.control.scale({ position: "bottomright", metric: true, imperial: false, maxWidth: 120 }).addTo(map);
    return () => { scale.remove(); stopLiving(); setMap(null); };
  }, [map, setMap]);
  useMapEvents({
    mousemove: e => cursorStore.set({ lat: e.latlng.lat, lng: e.latlng.lng }),
    mouseout: () => cursorStore.set(null),
    moveend: () => publishView(map),
    zoomend: () => publishView(map),
  });
  return null;
}

function MapControls() {
  return (
    <div className="atlas ws-mapctl" aria-label="Map orientation">
      <div className="ws-north" role="img" aria-label="North is up" title="North is up (the map is not rotated)">
        <Navigation2 size={ICON.md} strokeWidth={ICON.stroke} aria-hidden />
        <span>N</span>
      </div>
    </div>
  );
}

/** Tile (z/x/y) of the active basemap containing a point: the thumbnail on the layer button. */
function tileUrl(lat: number, lng: number, zoom: number, basemapId: string) {
  const z = Math.max(10, Math.min(15, Math.round(zoom) - 1));
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return basemapById(basemapId).thumb(z, x, y);
}

/**
 * Map controls, one column in the map's right gutter (styles/map-controls.css; a row on phones):
 * the legend, a layer tile (live preview of the basemap; opens the layers) and a pill:
 * Batangas City (recentre) · Fit all · + · −. The legend card and layers menu open to the left.
 */
function MapDock() {
  const { map, layers, setLayerVisible, fitBounds, markerColor } = useWorkspace();
  const pathname = usePathname();
  const ests = useEstablishments();
  const view = useSyncExternalStore(viewStore.subscribe, viewStore.get, () => null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const onExplorer = pathname.startsWith("/explorer");

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown); window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);
  useEffect(() => { setOpen(false); }, [pathname]);

  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const prefs = usePrefs();
  const thumb = view ? tileUrl(view.lat, view.lng, view.zoom, prefs.basemap) : tileUrl(DEFAULT_VIEW.lat, DEFAULT_VIEW.lng, DEFAULT_VIEW.zoom, prefs.basemap);

  return (
    <div className="atlas ws-mapdock" ref={box} aria-label="Map controls">
      {!open && <MapLegend />}
      {(layers.length > 0 || onExplorer) && (
        <button type="button" className="ws-mapdock__tile" aria-haspopup="dialog" aria-expanded={onExplorer ? undefined : open}
          title="Layers" onClick={() => (onExplorer ? window.dispatchEvent(new Event(OPEN_LAYERS_EVENT)) : setOpen(o => !o))}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={thumb} alt="" width={58} height={44} />
          <span>Layers</span>
        </button>
      )}
      {open && !onExplorer && (
        <div className="ws-pop ws-mapdock__pop" role="dialog" aria-label="Layers">
          <div className="t-label ws-menu__head">Layers</div>
          {layers.map(l => (
            <button key={l.id} type="button" role="menuitemcheckbox" aria-checked={l.visible} className="ws-menu__item"
              onClick={() => setLayerVisible(l.id, !l.visible)}>
              <span className="ws-menu__check">{l.visible && <Check size={16} strokeWidth={2} aria-hidden />}</span>
              <span style={{ flex: 1 }}>{l.label}{l.source && <span className="ws-menu__src">{l.source}</span>}</span>
            </button>
          ))}
          {markerColor === "gi" && <HotspotMenu />}
          <BasemapChoice />
        </div>
      )}
      <div className="ws-mapdock__pill">
        <button type="button" title="Recentre on Batangas City" aria-label="Recentre on Batangas City"
          onClick={() => map?.flyTo([DEFAULT_VIEW.lat, DEFAULT_VIEW.lng], DEFAULT_VIEW.zoom, { animate: !reduce(), duration: reduce() ? 0 : 0.6 })}>
          <LocateFixed size={16} strokeWidth={1.75} aria-hidden /><span className="ws-mapdock__txt">Batangas City</span>
        </button>
        <span className="ws-mapdock__sep" aria-hidden />
        <button type="button" title="Fit all establishments" aria-label="Fit all establishments" disabled={!ests.data?.length}
          onClick={() => ests.data && fitBounds(ests.data.map(e => [e.latitude, e.longitude]))}>
          <Maximize size={16} strokeWidth={1.75} aria-hidden /><span className="ws-mapdock__txt">Fit all</span>
        </button>
        <span className="ws-mapdock__sep" aria-hidden />
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => map?.zoomIn()}>
          <Plus size={16} strokeWidth={1.75} aria-hidden />
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => map?.zoomOut()}>
          <Minus size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Modules whose map shows the establishment point layer with the "Colour by" switch. */
const COLOUR_BY_PATHS = ["/explorer", "/dashboard", "/establishments", "/routes"];
/** Modules whose establishment markers are always coloured by type. */
const TYPE_ONLY_PATHS = ["/analytics", "/forecasting", "/generation"];

/**
 * The map legend (top of the map-controls column; its card opens to the left). It switches with the
 * active point layer and its title names it; on Colour-by modules it holds the switch.
 */
function MapLegend() {
  const pathname = usePathname();
  const { layers, markerColor, setMarkerColor } = useWorkspace();
  const hot = useHotspots();
  const ests = useEstablishments();
  const colourBy = COLOUR_BY_PATHS.some(p => pathname.startsWith(p));
  const typeOnly = TYPE_ONLY_PATHS.some(p => pathname.startsWith(p));
  const pointsOff = layers.some(l => l.id === "establishments" && !l.visible);
  const [folded, setFolded] = useFold("map-legend", true);
  if ((!colourBy && !typeOnly) || pointsOff) return null;
  const gi = colourBy && markerColor === "gi";
  const typeCounts: Record<string, number> = {};
  (ests.data ?? []).forEach(e => { typeCounts[e.type] = (typeCounts[e.type] ?? 0) + 1; });
  const noRecords = Math.max(0, (ests.data?.length ?? 0) - (hot.data?.length ?? 0));
  // Minimized by default: one small chip; open it for the full legend and the Colour-by switch.
  if (folded) {
    const dots = gi ? [giColor.high, giColor.medium, giColor.coldspot] : Object.values(classColor).slice(0, 3);
    return <FoldPill label="Legend" onClick={() => setFolded(false)} className="ws-legend ws-legend--pill"
      lead={<span className="fold-pill__dots" aria-hidden>{dots.map((c, i) => <span key={i} style={{ background: c }} />)}</span>} />;
  }
  return (
    <section className="surface-panel ws-legend" aria-label={`Map legend: ${gi ? "Gi* hotspots" : "Establishment type"}`}>
      <div className="ws-legend__title">
        <span className="t-label">{gi ? "Gi* hotspots" : "Establishment type"}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
          {gi && <InfoTip label="About the Gi* hotspot layer">{GI_PARAMS_NOTE} Disc size shows the confidence level (×1.1 / ×1.0 / ×0.9 for 99 / 95 / 90 %) and shrinks as you zoom out.</InfoTip>}
          <FoldButton label="Minimize legend" onClick={() => setFolded(true)} />
        </span>
      </div>
      {gi
        ? <HotspotLegend rows={(hot.data ?? []).map(h => ({ category: h.category }))} noRecords={noRecords} info={false} />
        : <TypeLegend counts={ests.data ? typeCounts : undefined} />}
      {colourBy && <>
        <span className="atlas-soft" style={{ fontSize: 12 }}>Color by</span>
        <ColourBy value={markerColor} onChange={setMarkerColor} />
      </>}
    </section>
  );
}

/** Gi* hotspot display options in the layers menu (modules other than the GIS Explorer). */
function HotspotMenu() {
  const prefs = usePrefs();
  return (
    <div style={{ padding: "6px 12px 8px", display: "grid", gap: 8, borderTop: "1px solid var(--atlas-line)" }}>
      <div className="t-label">Hotspot markers</div>
      <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }} role="radiogroup" aria-label="Marker label">
        <span className="t-meta" style={{ marginRight: 4 }}>Marker label</span>
        {([["none", "None"], ["rank", "WCO rank"], ["week", "L/week"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={prefs.hotspotLabel === k}
            className="atlas-btn atlas-btn--sm" onClick={() => setPrefs({ hotspotLabel: k })}>{l}</button>
        ))}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
        <input type="checkbox" checked={prefs.hotspotShowNs} onChange={e => setPrefs({ hotspotShowNs: e.target.checked })}
          style={{ accentColor: "var(--atlas-emerald)" }} />
        <span className="t-meta">Show not significant</span>
      </label>
    </div>
  );
}

/** Basemap choice (only shown when more than one basemap is enabled in lib/map/basemaps.ts). */
export function BasemapChoice() {
  const prefs = usePrefs();
  const active = basemapById(prefs.basemap);
  if (ENABLED_BASEMAPS.length < 2) return <div className="ws-menu__item t-meta" style={{ cursor: "default" }}>Basemap: {active.label}</div>;
  return (
    <>
      <div className="t-label ws-menu__head">Basemap</div>
      {ENABLED_BASEMAPS.map(b => (
        <button key={b.id} type="button" role="menuitemradio" aria-checked={b.id === active.id} className="ws-menu__item"
          onClick={() => setPrefs({ basemap: b.id })}>
          <span className="ws-menu__check">{b.id === active.id && <Check size={16} strokeWidth={2} aria-hidden />}</span>
          <span style={{ flex: 1 }}>{b.label}</span>
        </button>
      ))}
    </>
  );
}

/** The active basemap tile layer; keyed by id so the attribution switches with it. */
function Basemap() {
  const prefs = usePrefs();
  const b = basemapById(prefs.basemap);
  // Dark imagery: floating panels switch to the dense float surface (atlas-ui.css).
  useEffect(() => {
    document.body.dataset.basemap = b.dark ? "dark" : "light";
    return () => { delete document.body.dataset.basemap; };
  }, [b.dark]);
  return <TileLayer key={b.id} {...tileProps(b)} />;
}

export default function WorkspaceMap() {
  const v = initialView();
  return (
    <>
      <div className="ws-map" aria-label="Map of Batangas City">
        <MapContainer center={[v.lat, v.lng]} zoom={v.zoom} zoomControl={false} preferCanvas
          style={{ position: "absolute", inset: 0 }} minZoom={10} maxZoom={19}>
          <Basemap />
          <Bridge />
        </MapContainer>
        <MapControls />
      </div>
      {/* Outside .ws-map: that box is a stacking context (z-index 0), which kept the legend card and the
          layers menu (position: fixed, z dock) underneath every floating panel. */}
      <MapDock />
    </>
  );
}
