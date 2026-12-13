"use client";

/**
 * GIS Explorer: the primary workspace module.
 *
 * Registers its layers with the shell, draws them on the shared map, hosts the
 * tool dock and panels, and keeps the view in the URL (map centre/zoom, layers,
 * marker colour, class filter, area + filter, selection, compare, pin) so a
 * refresh or a shared link restores it exactly. Saved views store the same query.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Crosshair, Eraser, FileDown, Filter, Hand, Layers, Link2, MapPin, MousePointer2, PenTool, Ruler } from "lucide-react";
import { OPEN_LAYERS_EVENT, requestMapPdf } from "@/lib/map/map-pdf";
import ChipRow from "@/components/workspace/explorer/ChipRow";
import type { NavigationIntent } from "@/lib/routing/collector-types";
import { viewStore } from "@/lib/map/map-stores";
import { parseViewState, serializeViewState, type ViewState } from "@/lib/map/view-state";
import { toast } from "@/components/layout/Toast";
import { useAuth } from "@/lib/auth-context";
import { useLocationConfig } from "@/lib/routing/useLocationSharing";
import { useWorkspace, type LayerDef } from "@/components/workspace/WorkspaceContext";
import { ExplorerProvider, useExplorer } from "@/components/workspace/explorer/ExplorerStore";
import { AreaPanel, LayerPanel, MeasurePanel, MultiPanel, PinPanel } from "@/components/workspace/explorer/ExplorerPanels";
import { Inspector, RoutePanel, copyText } from "@/components/workspace/explorer/Inspector";
import ToolDock from "@/components/workspace/explorer/ToolDock";
import { useExplorerData } from "@/components/workspace/explorer/useExplorerData";
import { useFilteredPoints } from "@/components/workspace/explorer/useFilteredPoints";

const ExplorerLayers = dynamic(() => import("@/components/workspace/explorer/ExplorerLayers"), { ssr: false });
const LiveNavigation = dynamic(() => import("@/components/routes/LiveNavigation"), { ssr: false });
const MapPdf = dynamic(() => import("@/components/workspace/explorer/MapPdf"), { ssr: false });
const WorkspaceHotspots = dynamic(() => import("@/components/map/WorkspaceHotspots"), { ssr: false });

/** One point layer; "Colour by" (Establishment type / Hotspot) decides how it is drawn. */
const LAYERS: LayerDef[] = [
  { id: "establishments", label: "Establishments", visible: true, source: "/establishments · /gis/hotspots" },
  { id: "heat", label: "WCO density (KDE)", visible: false, source: "/gis/kde · relative 0–1" },
];
/** Admins only, and only while the server enables location sharing. */
const LIVE_LAYER: LayerDef = {
  id: "live", label: "Live collectors", visible: false, source: "/analysis/collector-locations/latest · opted-in only",
};

export default function ExplorerPage() {
  return <ExplorerProvider><Explorer /></ExplorerProvider>;
}

function Explorer() {
  const ws = useWorkspace();
  const ex = useExplorer();
  const router = useRouter();
  const { points } = useExplorerData();
  const [nav, setNav] = useState<NavigationIntent | null>(null);
  const [ready, setReady] = useState(false);
  const [viewFromUrl, setViewFromUrl] = useState(false);
  const pendingView = useRef<ViewState["view"] | null>(null);
  const { registerLayers, registerActions, setLayerVisible, setMarkerColor, setCompare, select, setCounts, map } = ws;
  const { setHiddenClasses, setArea, setAreaFilter, setPin, setQuick, setLayersPanel } = ex;

  // Apply a view state (from the URL on load, or a saved view).
  const apply = useCallback((s: ViewState) => {
    if (s.layers) LAYERS.forEach(d => setLayerVisible(d.id, s.layers!.includes(d.id)));
    if (s.color) setMarkerColor(s.color);
    setHiddenClasses(s.hiddenClasses ?? []);
    setQuick(s.quick ?? "all");
    setArea(s.area ?? null);
    setAreaFilter(!!s.areaFilter);
    setPin(s.pin ?? null);
    if (s.compare) setCompare(s.compare);
    select(s.selected ?? null);
    if (s.view) pendingView.current = s.view;
  }, [setLayerVisible, setMarkerColor, setHiddenClasses, setQuick, setArea, setAreaFilter, setPin, setCompare, select]);

  // The live-collectors layer joins the list once the permission and server flag are known.
  const { can } = useAuth();
  const sharingCfg = useLocationConfig();
  const liveAllowed = can("location_view") && !!sharingCfg?.enabled;
  useEffect(() => {
    if (ready && liveAllowed) registerLayers([...LAYERS, LIVE_LAYER]);
  }, [ready, liveAllowed, registerLayers]);

  // The map's layer tile (bottom-left) opens the full Layers panel here.
  useEffect(() => {
    const open = () => setLayersPanel(true);
    window.addEventListener(OPEN_LAYERS_EVENT, open);
    return () => window.removeEventListener(OPEN_LAYERS_EVENT, open);
  }, [setLayersPanel]);

  useEffect(() => {
    registerLayers(LAYERS);
    const s = parseViewState(window.location.search);
    setViewFromUrl(!!s.view);
    apply(s);
    setReady(true);
    return () => { registerLayers([]); setCounts(null); };
    // Once per visit: later changes are written to the URL, not read from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A view from the URL or a saved view is applied once the shared map exists.
  useEffect(() => {
    if (!map || !pendingView.current) return;
    const v = pendingView.current;
    pendingView.current = null;
    map.setView([v.lat, v.lng], v.zoom, { animate: false });
  });

  // ── Write the state to the URL (debounced) ──────────────────────────────
  const currentQuery = useCallback(() => {
    const v = viewStore.get();
    return serializeViewState({
      view: v ? { lat: v.lat, lng: v.lng, zoom: v.zoom } : undefined,
      layers: ws.layers.filter(l => l.visible).map(l => l.id),
      selected: ws.selectedId, color: ws.markerColor, hiddenClasses: Array.from(ex.hiddenClasses),
      area: ex.area, areaFilter: ex.areaFilter, compare: ws.compare, pin: ex.pin, quick: ex.quick,
    });
  }, [ws.layers, ws.selectedId, ws.markerColor, ws.compare, ex.hiddenClasses, ex.area, ex.areaFilter, ex.pin, ex.quick]);

  const timer = useRef<number | null>(null);
  const writeUrl = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const q = currentQuery();
      window.history.replaceState(window.history.state, "", q ? `/explorer?${q}` : "/explorer");
    }, 250);
  }, [currentQuery]);

  useEffect(() => { if (ready && ws.layers.length) writeUrl(); }, [ready, writeUrl, ws.layers.length]);
  useEffect(() => (ready ? viewStore.subscribe(writeUrl) : undefined), [ready, writeUrl]);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const applyQuery = useCallback((q: string) => {
    const s = parseViewState(q);
    apply(s);
    if (s.view && map) { map.setView([s.view.lat, s.view.lng], s.view.zoom); pendingView.current = null; }
    toast("Saved view applied.", "success");
  }, [apply, map]);

  // ── Palette actions for this module ─────────────────────────────────────
  useEffect(() => registerActions("explorer", [
    { id: "copy-link", group: "View", icon: Link2, label: "Copy link to this view", run: () => copyText(window.location.href) },
    { id: "map-pdf", group: "View", icon: FileDown, label: "Export map (PDF)", run: requestMapPdf },
    { id: "layers-panel", group: "Panels", icon: Layers, label: ex.layersPanel ? "Hide layers panel" : "Show layers panel", shortcut: "L",
      run: () => ex.setLayersPanel(!ex.layersPanel) },
    { id: "t-select", group: "Tools", icon: MousePointer2, label: "Select tool", shortcut: "V", run: () => ex.setTool("select") },
    { id: "t-pan", group: "Tools", icon: Hand, label: "Pan tool", shortcut: "H", run: () => ex.setTool("pan") },
    { id: "t-measure", group: "Tools", icon: Ruler, label: "Measure straight-line distance", shortcut: "M",
      run: () => { ex.setMeasure([]); ex.setMeasureDone(false); ex.setTool("measure"); } },
    { id: "t-pin", group: "Tools", icon: MapPin, label: "Drop a pin", shortcut: "P", run: () => ex.setTool("pin") },
    { id: "t-area", group: "Tools", icon: PenTool, label: "Draw an area", shortcut: "A", run: () => ex.setTool("area") },
    ...(ex.area ? [
      { id: "area-filter", group: "Area", icon: Filter, label: ex.areaFilter ? "Show all establishments" : "Filter map to drawn area",
        run: () => ex.setAreaFilter(!ex.areaFilter) },
      { id: "area-clear", group: "Area", icon: Eraser, label: "Clear drawn area", run: () => { ex.setArea(null); ex.setAreaFilter(false); } },
    ] : []),
    ...(ex.pin ? [{ id: "pin-clear", group: "Pin", icon: Crosshair, label: "Remove dropped pin", run: () => ex.setPin(null) }] : []),
    ...(ex.measure.length ? [{ id: "measure-clear", group: "Tools", icon: Eraser, label: "Clear measurement",
      run: () => { ex.setMeasure([]); ex.setMeasureDone(false); } }] : []),
    ...(ex.hiddenClasses.size ? [{ id: "classes-all", group: "Layers", icon: Layers, label: "Show all establishment classes",
      run: () => ex.setHiddenClasses([]) }] : []),
  ]), [registerActions, ex]);

  const selected = useMemo(() => points.find(p => p.id === ws.selectedId) ?? null, [points, ws.selectedId]);
  const { filtered } = useFilteredPoints();
  const filteredIds = useMemo(() => new Set(filtered.map(p => p.id)), [filtered]);

  return (
    <>
      <ExplorerLayers viewFromUrl={viewFromUrl} />
      <ChipRow />
      {ex.layersPanel && <LayerPanel currentQuery={currentQuery} applyQuery={applyQuery} />}
      <MultiPanel />
      <MeasurePanel />
      <AreaPanel />
      <PinPanel />
      <RoutePanel onNavigate={setNav} />
      {ws.markerColor === "gi" && ws.layers.find(l => l.id === "establishments")?.visible && (
        <WorkspaceHotspots onlyIds={filteredIds} onDetails={id => select(id)} onRoute={id => router.push(`/routes?mode=tsp&ids=${id}`)} />
      )}
      {selected && <Inspector key={selected.id} point={selected} />}
      <ToolDock />
      <MapPdf />
      {nav && <LiveNavigation intent={nav} onExit={() => setNav(null)} />}
    </>
  );
}
