"use client";

/**
 * Route Optimization module (workspace). Left panel with four tabs, the shared
 * map, and a floating summary card for the active result.
 *
 *  - Collector Finder (collector_ranking permission): ranked nearest / most-WCO
 *    establishments, road routes, trips, live navigation.
 *  - Volume target (collector_ranking permission): POST /routes/demand-plan — the stops AND
 *    their order that collect a required volume with the least road distance.
 *  - Multi-stop: POST /routes/collection-route (nearest-neighbour order from the
 *    depot; OSRM road geometry). Auto-saved to history for editors.
 *  - Point-to-point: POST /routes/compute (road distance between two establishments).
 *  - History: GET/DELETE /routes/saved; loading a route draws it on the map.
 *
 * Hand-off URLs are unchanged: ?mode=tsp&ids=1,2&depot=lat,lng and
 * ?mode=finder&origin=lat,lng. Ranking and sequencing are server-side and untouched.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Check, Crosshair, FileDown, Navigation, Route, Trash2, X } from "lucide-react";
import { useFold } from "@/components/ui/Fold";
import { InfoSheet } from "@/components/ui/Sheet";
import { useAuth } from "@/lib/auth-context";
import { reportRouting } from "@/lib/routing/routing-health";
import { invalidate, useApiData, useEstablishments, useHotspots } from "@/lib/data";
import { printWhenReady, deferred } from "@/lib/ui/print";
import { giColor } from "@/lib/ui/tokens";
import type { NavigationIntent } from "@/lib/routing/collector-types";
import { Button, IconButton } from "@/components/ui/Button";
import { Chip, ProvenanceChip } from "@/components/ui/Chip";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { GroupBox } from "@/components/ui/GroupBox";
import SharedStopTable from "@/components/routes/StopTable";
import { StatTile } from "@/components/ui/GroupBox";
import { fmtDate, fmtKm, fmtLTotal, fmtMin } from "@/lib/format";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { InfoTip } from "@/components/ui/InfoTip";
import { ListCard } from "@/components/ui/ListCard";
import { StopTimeline, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { toast } from "@/components/layout/Toast";
import CollectorFinderPanel from "@/components/routes/CollectorFinderPanel";
import DemandPlanPanel from "@/components/routes/DemandPlanPanel";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import DocPanel from "@/components/workspace/DocPanel";
import PlaceSearch from "@/components/workspace/PlaceSearch";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { apiFetch } from "@/components/establishments/dialogs";

const WorkspaceHotspots = dynamic(() => import("@/components/map/WorkspaceHotspots"), { ssr: false });
const LiveNavigation = dynamic(() => import("@/components/routes/LiveNavigation"), { ssr: false });
const RouteMap = dynamic(() => import("@/components/map/RouteMapView"), { ssr: false });
const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });
const PointPin = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PointPin), { ssr: false });
const PlannedRoute = dynamic(() => import("@/components/workspace/RouteLayers").then(m => m.PlannedRoute), { ssr: false });

interface RouteStop {
  stop_number: number; establishment_id: number; name: string; wco_code: string; barangay: string | null;
  avg_liters: number; lat: number; lng: number; leg_distance_km: number; cumulative_distance_km: number;
  /** Present on API responses; may be missing on older saved routes. */
  leg_distance_basis?: "road" | "straight_line";
}
interface RouteResult {
  depot_lat: number; depot_lng: number; depot_name: string; stops: RouteStop[];
  total_distance_km: number; total_establishments: number; estimated_duration_min: number; total_wco_liters: number;
  algorithm: string; computation_time_ms: number; geometry?: [number, number][] | null;
  distance_basis?: "road" | "straight_line" | "mixed"; is_heuristic?: boolean; warnings?: string[];
}
interface SavedRoute {
  id: number; name: string; depot_name: string; depot_lat: number; depot_lng: number;
  total_distance_km: number; total_establishments: number; total_wco_liters: number; estimated_duration_min: number;
  algorithm: string; stops_json: RouteStop[] | null; geometry_json: [number, number][] | null; created_at: string;
}
type Mode = "finder" | "volume" | "tsp" | "p2p" | "history";
/** How long a deleted saved route can be restored: the toast's lifetime with an action (Toast.tsx, info 3.5 s + 3 s). */
const UNDO_MS = 6500;
type Pt = { lat: number; lng: number };

const DEFAULT_DEPOT = { lat: 13.7565, lng: 121.0583, name: "Batangas City Hall" };
/** Point-to-point travel time shown by the previous planner: distance at an assumed 30 km/h. */
const P2P_SPEED_KMH = 30;
const errText = (e: unknown) => String(e).replace(/^(Type)?Error:\s*/, "");

export default function RoutesModule() {
  const { user, can } = useAuth();
  const canFind = can("collector_ranking");
  const canEdit = can("edit");
  const { registerLayers, layers, markerColor } = useWorkspace();
  const router = useRouter();
  // One point layer; "Colour by" (map legend) draws it by establishment type or Gi* hotspot class.
  const pointsOn = layers.find(l => l.id === "establishments")?.visible ?? true;
  const giMode = markerColor === "gi";
  const ests = useEstablishments();
  const hotspots = useHotspots();
  const saved = useApiData<SavedRoute[]>("/routes/saved");

  const [mode, setMode] = useState<Mode>(user?.role === "collector" ? "finder" : "tsp");
  const [navIntent, setNavIntent] = useState<NavigationIntent | null>(null);
  const [finderOrigin, setFinderOrigin] = useState<Pt | null>(null);
  const [handoffKey, setHandoffKey] = useState(0);

  const [depot, setDepot] = useState<Pt>({ lat: DEFAULT_DEPOT.lat, lng: DEFAULT_DEPOT.lng });
  const [depotName, setDepotName] = useState(DEFAULT_DEPOT.name);
  const [pickDepot, setPickDepot] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [filterText, setFilterText] = useState("");
  const [hotspotOnly, setHotspotOnly] = useState(false);
  const [p2pFrom, setP2pFrom] = useState<number | null>(null);
  const [p2pTo, setP2pTo] = useState<number | null>(null);

  const [computing, setComputing] = useState(false);
  const [result, setResult] = useState<RouteResult | null>(null);
  const [p2p, setP2p] = useState<{ distance_m: number; geometry?: [number, number][] | null; from: number; to: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  // Route summary cards can be minimized to their title row (remembered).
  const [summaryFolded, setSummaryFolded] = useFold("route-summary", false);
  const routeReady = useRef<() => void>(() => {});

  const hot = useMemo(() => new Map((hotspots.data ?? []).map(h => [h.establishment_id, h])), [hotspots.data]);
  const cityMax = useMemo(() => Math.max(0, ...(hotspots.data ?? []).map(h => h.avg_liters)), [hotspots.data]);
  const all = useMemo(() => ests.data ?? [], [ests.data]);
  const barangays = useMemo(() => Array.from(new Set(all.map(e => e.barangay).filter((b): b is string => !!b))).sort(), [all]);

  useEffect(() => {
    registerLayers([{ id: "establishments", label: "Establishments", visible: true, source: "/establishments · /gis/hotspots" }]);
    return () => registerLayers([]);
  }, [registerLayers]);

  // Hand-off from the GIS Explorer / Establishments (read once on arrival; a second run would read
  // back the mode this page has just written to the URL).
  const handoffRead = useRef(false);
  useEffect(() => {
    if (handoffRead.current) return;
    handoffRead.current = true;
    const q = new URLSearchParams(window.location.search);
    const point = (s: string | null) => {
      const [a, b] = (s ?? "").split(",").map(Number);
      return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
    };
    const m = q.get("mode");
    if (m === "tsp") {
      setMode("tsp");
      const ids = (q.get("ids") ?? "").split(",").map(Number).filter(n => Number.isInteger(n) && n > 0);
      if (ids.length) setSelected(new Set(ids));
      const d = point(q.get("depot"));
      if (d) { setDepot(d); setDepotName("Dropped pin"); }
    } else if (m === "finder") {
      // Permissions may still be loading: apply the finder hand-off once they are known (effect below).
      pendingFinder.current = { origin: point(q.get("origin")) };
    } else if (m === "volume") {
      pendingFinder.current = { origin: null, mode: "volume" };
    } else if (m === "p2p" || m === "history") setMode(m);
    const load = Number(q.get("load"));
    if (Number.isInteger(load) && load > 0) pendingLoad.current = load;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // ?mode=finder hand-off, applied as soon as the user's permissions allow the Collector Finder.
  const pendingFinder = useRef<{ origin: { lat: number; lng: number } | null; mode?: "volume" } | null>(null);
  useEffect(() => {
    const p = pendingFinder.current;
    if (!p || !canFind) return;
    pendingFinder.current = null;
    if (p.mode === "volume") { setMode("volume"); return; }
    setMode("finder");
    if (p.origin) { setFinderOrigin(p.origin); setHandoffKey(k => k + 1); }
  }, [canFind]);
  // ?load=<saved route id> (from Overview): draw that saved route once history has loaded.
  const pendingLoad = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingLoad.current || !saved.data) return;
    const r = saved.data.find(x => x.id === pendingLoad.current);
    if (r) loadSaved(r); else toast(`Saved route #${pendingLoad.current} was not found.`, "warning");
    pendingLoad.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.data]);
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get("mode") === mode) return;
    ["ids", "depot", "origin", "load"].forEach(k => u.searchParams.delete(k));
    u.searchParams.set("mode", mode);
    window.history.replaceState(window.history.state, "", u.toString());
  }, [mode]);

  const visible = all.filter(e => {
    const t = filterText.toLowerCase();
    const txt = !t || e.name.toLowerCase().includes(t) || (e.barangay ?? "").toLowerCase().includes(t) || e.wco_code.toLowerCase().includes(t);
    const h = hot.get(e.id);
    return txt && (!hotspotOnly || (h && (h.category === "high" || h.category === "medium")));
  });
  const allVisibleSelected = visible.length > 0 && visible.every(e => selected.has(e.id));
  // Stops first: the order is taken when the list or its filter changes, not on every click,
  // so a card never jumps away from the pointer that just toggled it.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const visibleKey = visible.map(e => e.id).join(",");
  const stopsFirst = useMemo(() => {
    const sel = selectedRef.current;
    return [...visible].sort((a, b) => Number(sel.has(b.id)) - Number(sel.has(a.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey, loadedId]);

  function toggle(id: number) {
    setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function computeRoute() {
    if (!selected.size) { setError("Select at least one establishment."); return; }
    setError(null); setComputing(true); setResult(null); setP2p(null);
    try {
      const res = await apiFetch<RouteResult>("/routes/collection-route", {
        method: "POST",
        body: JSON.stringify({ depot_lat: depot.lat, depot_lng: depot.lng, depot_name: depotName.trim() || "Depot",
                               establishment_ids: Array.from(selected) }),
      });
      setResult(res); setLoadedId(null);
      reportRouting(res.distance_basis === "straight_line" || res.distance_basis === "mixed" ? "estimated" : "road");
      if (!canEdit) return;
      // Auto-save into route history (best-effort, as before).
      const stamp = new Date().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      apiFetch<SavedRoute>("/routes/saved", {
        method: "POST",
        body: JSON.stringify({
          name: `${res.depot_name} · ${res.stops.length} stops · ${stamp}`, depot_name: res.depot_name,
          depot_lat: res.depot_lat, depot_lng: res.depot_lng, total_distance_km: res.total_distance_km,
          total_establishments: res.total_establishments, total_wco_liters: res.total_wco_liters,
          estimated_duration_min: res.estimated_duration_min, algorithm: res.algorithm,
          stops_json: res.stops, geometry_json: res.geometry ?? null,
        }),
      }).then(s => { setLoadedId(s.id); invalidate("/routes/saved"); saved.reload(); }).catch(() => {});
    } catch (e) { setError(errText(e)); }
    finally { setComputing(false); }
  }

  async function computeP2P() {
    if (!p2pFrom || !p2pTo) { setError("Select both a start and an end establishment."); return; }
    if (p2pFrom === p2pTo) { setError("Start and end must be different establishments."); return; }
    setError(null); setComputing(true); setResult(null); setP2p(null);
    try {
      const res = await apiFetch<{ total_distance_m: number; geometry?: [number, number][] | null }>(
        `/routes/compute?source_id=${p2pFrom}&target_id=${p2pTo}&algorithm=dijkstra_shortest`, { method: "POST" });
      setP2p({ distance_m: res.total_distance_m, geometry: res.geometry, from: p2pFrom, to: p2pTo });
      reportRouting(res.geometry && res.geometry.length > 1 ? "road" : "estimated");
    } catch (e) { setError(errText(e)); }
    finally { setComputing(false); }
  }

  function loadSaved(r: SavedRoute) {
    setMode("tsp"); setP2p(null); setError(null);
    setDepotName(r.depot_name); setDepot({ lat: r.depot_lat, lng: r.depot_lng }); setLoadedId(r.id);
    setSelected(new Set((r.stops_json ?? []).map(s => s.establishment_id)));
    setResult({ depot_lat: r.depot_lat, depot_lng: r.depot_lng, depot_name: r.depot_name, stops: r.stops_json ?? [],
                total_distance_km: r.total_distance_km, total_establishments: r.total_establishments,
                estimated_duration_min: r.estimated_duration_min, total_wco_liters: r.total_wco_liters,
                algorithm: r.algorithm, computation_time_ms: 0, geometry: r.geometry_json });
  }

  // Delete with Undo: the route leaves the list at once; the DELETE is sent when the Undo window closes
  // (or immediately if the page unmounts first), so Undo never needs to re-create the route.
  const [hiddenIds, setHiddenIds] = useState<Set<number>>(new Set());
  const delTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const commitDelete = useCallback(async (id: number) => {
    delTimers.current.delete(id);
    try {
      await apiFetch(`/routes/saved/${id}`, { method: "DELETE" });
      setLoadedId(cur => (cur === id ? null : cur));
      invalidate("/routes/saved"); saved.reload();
    } catch (e) { toast(`Could not delete the route: ${errText(e)}. It is back in the list.`, "error"); }
    finally { setHiddenIds(prev => { const n = new Set(prev); n.delete(id); return n; }); }
  }, [saved]);
  function deleteSaved(r: SavedRoute) {
    if (delTimers.current.has(r.id)) return;
    setHiddenIds(prev => new Set(prev).add(r.id));
    delTimers.current.set(r.id, setTimeout(() => void commitDelete(r.id), UNDO_MS));
    toast(`Deleted "${r.name}" from history.`, "info", { label: "Undo", onClick: () => {
      const t = delTimers.current.get(r.id);
      if (t) clearTimeout(t);
      delTimers.current.delete(r.id);
      setHiddenIds(prev => { const n = new Set(prev); n.delete(r.id); return n; });
    } });
  }
  useEffect(() => () => {
    // Leaving the page ends the Undo window: send the pending deletes now.
    delTimers.current.forEach((t, id) => { clearTimeout(t); void apiFetch(`/routes/saved/${id}`, { method: "DELETE" }).then(() => invalidate("/routes/saved")).catch(() => {}); });
    delTimers.current.clear();
  }, []);
  const savedList = (saved.data ?? []).filter(r => !hiddenIds.has(r.id));

  function exportPDF() {
    if (printing || !result) return;
    const { promise, resolve } = deferred();
    routeReady.current = resolve;
    setPrinting(true);
    void printWhenReady(promise, () => setPrinting(false), { bodyClass: "wco-route-printing", pageCss: `
      @media print {
        @page { margin: 1in; size: A4 portrait; }
        body.wco-route-printing *:not(:has(#route-print-area)):not(#route-print-area):not(#route-print-area *) { display: none !important; }
        body.wco-route-printing *:has(#route-print-area) {
          display: block !important; position: static !important; margin: 0 !important; padding: 0 !important;
          width: auto !important; max-width: none !important; height: auto !important; min-height: 0 !important;
          background: none !important; box-shadow: none !important; border: 0 !important; overflow: visible !important;
        }
        #route-print-area { font-family: var(--atlas-font-sans), system-ui, sans-serif !important; color: #202A25; }
        #route-print-area * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        #route-print-area table { width: 100% !important; font-size: 11px !important; border-collapse: collapse; }
        #route-print-area th, #route-print-area td { padding: 4px 6px; border-bottom: 1px solid #E5ECE7; text-align: left; }
        #route-print-area tr { break-inside: avoid; page-break-inside: avoid; }
        .leaflet-control-zoom { display: none !important; }
      }
    ` });
  }

  function navigateTour(r: RouteResult) {
    const stops = r.stops.map(s => ({ establishment_id: s.establishment_id, name: s.name, lat: s.lat, lng: s.lng }));
    if (!stops.length) return;
    setNavIntent({ origin: { lat: r.depot_lat, lng: r.depot_lng }, destination: stops[0], stops, choice: "fastest", route: null });
  }

  // ── Map content per tab ───────────────────────────────────────────────────
  const fromE = p2p ? all.find(e => e.id === p2p.from) : undefined;
  const toE = p2p ? all.find(e => e.id === p2p.to) : undefined;
  const showPlanner = mode === "tsp" || mode === "history";
  // Distance provenance of the planned route: ROAD, STRAIGHT, or MIXED when only some legs had a road route.
  const straightLegs = result ? result.stops.filter(s => s.leg_distance_basis === "straight_line").length : 0;
  const distKind: "road" | "straight" | "mixed" = !result ? "road"
    : result.distance_basis === "straight_line" ? "straight"
    : result.distance_basis === "mixed" || straightLegs > 0 ? "mixed" : "road";
  const markerPoints = useMemo(() => all.map(e => ({
    id: e.id, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude, barangay: e.barangay,
    detail: hot.get(e.id) ? `${fmt(hot.get(e.id)!.avg_liters, 1)} L/week mean` : "No WCO records",
  })), [all, hot]);
  const pickP2p = (id: number) => {
    if (!p2pFrom || (p2pFrom && p2pTo)) { setP2pFrom(id); setP2pTo(null); } else if (id !== p2pFrom) setP2pTo(id);
  };
  const p2pHighlight = useMemo(() => new Set([p2pFrom, p2pTo].filter((x): x is number => x != null)), [p2pFrom, p2pTo]);

  const tabs = [
    ...(canFind ? [{ id: "finder", label: "Collector Finder" }, { id: "volume", label: "Volume target" }] : []),
    { id: "tsp", label: "Multi-stop" }, { id: "p2p", label: "Point-to-point" },
    { id: "history", label: "History", count: saved.data ? savedList.length : undefined },
  ];

  return (
    <>
      {/* Shared-map layers for the planner tabs (the Finder draws its own). */}
      {showPlanner && (
        <>
          {!result && pointsOn && !giMode && <EstablishmentMarkers points={markerPoints} total={all.length} highlighted={selected} onPick={id => toggle(id)} />}
          {!result && pointsOn && giMode && (
            // Hotspot mode: "Add as stop" on the info card adds the establishment as a stop.
            <WorkspaceHotspots onDetails={id => router.push(`/explorer?sel=${id}`)} routeLabel="Add as stop"
              onRoute={id => { setSelected(prev => new Set(prev).add(id)); toast("Added as a stop.", "success"); }} />
          )}
          <PointPin point={depot} label={depotName || "Depot"} clickToSet={pickDepot}
            onMove={(la, ln, src) => { setDepot({ lat: la, lng: ln }); if (src === "click") { setPickDepot(false); setDepotName(n => n === DEFAULT_DEPOT.name ? "Map pin" : n); } }} />
          {result && <PlannedRoute depot={{ lat: result.depot_lat, lng: result.depot_lng }} depotName={result.depot_name} showDepot={false}
            stops={result.stops} geometry={result.geometry} fitKey={`tsp-${loadedId}-${result.stops.map(s => s.establishment_id).join("-")}`} />}
        </>
      )}
      {mode === "p2p" && (
        <>
          {!p2p && pointsOn && !giMode && <EstablishmentMarkers points={markerPoints} total={all.length} highlighted={p2pHighlight}
            onPick={pickP2p} />}
          {!p2p && pointsOn && giMode && (
            // Hotspot mode: the card's action sets From, then To.
            <WorkspaceHotspots onDetails={id => router.push(`/explorer?sel=${id}`)} onRoute={pickP2p} routeLabel={!p2pFrom || p2pTo ? "Route from here" : "Route here"} />
          )}
          {p2p && fromE && toE && (
            <PlannedRoute depot={{ lat: fromE.latitude, lng: fromE.longitude }} depotName={fromE.name}
              stops={[{ stop_number: 1, name: toE.name, barangay: toE.barangay, lat: toE.latitude, lng: toE.longitude }]}
              geometry={p2p.geometry} fitKey={`p2p-${p2p.from}-${p2p.to}`} />
          )}
        </>
      )}

      <DocPanel mode="wide" label="Route Optimization" collapsible yieldOnPhone={(showPlanner && !!result) || (mode === "p2p" && !!p2p)}
        title={mode === "finder" ? "Collector Finder" : mode === "volume" ? "Volume-target collection" : mode === "tsp" ? "Multi-stop route" : mode === "p2p" ? "Point-to-point" : "Route history"}>
        <div style={{ padding: "8px 16px 0" }}>
          <Tabs idPrefix="routes" label="Route tools" value={mode} items={tabs}
            onChange={v => { setMode(v as Mode); setError(null); if (v === "p2p" || v === "finder" || v === "volume") setResult(null); if (v !== "p2p") setP2p(null); }} />
        </div>

        <div style={{ padding: 16, display: "grid", gap: 14 }}>
          {mode === "finder" && canFind && (
            <CollectorFinderPanel key={handoffKey} barangays={barangays} initialOrigin={finderOrigin}
              onTripSaved={() => { invalidate("/routes/saved"); saved.reload(); }} onStartNavigation={setNavIntent} />
          )}

          {mode === "volume" && canFind && (
            <DemandPlanPanel onStartNavigation={setNavIntent} onSaved={() => { invalidate("/routes/saved"); saved.reload(); }} />
          )}

          {mode === "tsp" && (
            <>
              <GroupBox label="1 · Starting location" variant="tint"><section style={{ display: "grid", gap: 8 }} aria-label="Depot">
                <span className="t-meta">Depot or start point</span>
                <input className="ws-input" aria-label="Depot name" placeholder="Depot name, e.g. City Hall"
                  value={depotName} onChange={e => setDepotName(e.target.value)} />
                <PlaceSearch label="Search a place for the depot" onPick={(la, ln, name) => { setDepot({ lat: la, lng: ln }); setDepotName(name); }} />
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Button size="sm" icon={Crosshair} aria-pressed={pickDepot} onClick={() => setPickDepot(v => !v)}>
                    {pickDepot ? "Click the map to place the depot" : "Pick on map"}
                  </Button>
                  <span className="t-mono-sm atlas-soft">{depot.lat.toFixed(6)}, {depot.lng.toFixed(6)}</span>
                </div>
              </section></GroupBox>

              <GroupBox label="2 · Stops" variant="tint" actions={<span className="t-meta" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><span className="t-mono-sm">{selected.size}</span> selected<InfoTip label="Choosing stops">Click markers on the map, or cards below, to add or remove stops. Checked cards are stops and are listed first; the visiting order is set when the route is optimized.</InfoTip></span>}><section style={{ display: "grid", gap: 8 }} aria-label="Stops">
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input className="ws-input" style={{ flex: "1 1 160px", minWidth: 0 }} aria-label="Filter establishments"
                    placeholder="Filter by name, code or barangay" value={filterText} onChange={e => setFilterText(e.target.value)} />
                  <Chip selected={hotspotOnly} onClick={() => setHotspotOnly(v => !v)}>Hot spots only</Chip>
                  <Button size="sm" variant="ghost" disabled={!visible.length}
                    onClick={() => setSelected(prev => { const n = new Set(prev); visible.forEach(e => (allVisibleSelected ? n.delete(e.id) : n.add(e.id))); return n; })}>
                    {allVisibleSelected ? "Deselect shown" : "Select shown"}
                  </Button>
                  {selected.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>}
                </div>
                {ests.error ? <ErrorState message={ests.error} onRetry={ests.reload} />
                  : !ests.data ? <Skeleton height={200} />
                  : (
                    <ul className="lc-list" style={{ maxHeight: 340, overflowY: "auto", paddingRight: 2 }} aria-label="Establishments (selected are stops)">
                      {visible.length === 0 && <li className="t-meta" style={{ padding: 12 }}>No establishments match.</li>}
                      {stopsFirst.map(e => {
                        const h = hot.get(e.id);
                        const on = selected.has(e.id);
                        return (
                          <li key={e.id} className="stop-pick" data-on={on || undefined}>
                            {/* A check mark, not only a tint, says which cards are stops. */}
                            <span className="stop-pick__check" aria-hidden>{on && <Check size={13} strokeWidth={2.6} />}</span>
                            <ListCard name={e.name} id={e.wco_code} type={e.type} query={filterText} selected={on}
                              title={`${e.name} · ${e.barangay ?? "—"} · ${on ? "stop: click to remove" : "click to add as a stop"}`}
                              onClick={() => toggle(e.id)}
                              value={h ? fmt(h.avg_liters, 1) : "—"} unit={h ? "L/week" : undefined}
                              viz={h ? <WcoBar value={h.avg_liters} max={cityMax} potential={potentialFromGi(h.category)} unit="L/week" width={64} />
                                : <span className="t-meta">No records</span>} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
              </section></GroupBox>

              <Button variant="primary" icon={Route} loading={computing} disabled={!selected.size} onClick={computeRoute}>
                Optimize route ({selected.size} stop{selected.size !== 1 ? "s" : ""})
              </Button>
              {error && <ErrorState message={error} />}
              {result && <GroupBox label="3 · Route results" variant="raised"><StopTable r={result} /></GroupBox>}
            </>
          )}

          {mode === "p2p" && (
            <section style={{ display: "grid", gap: 10 }} aria-label="Point to point">
              <div>
                <label className="t-label" htmlFor="p2p-from" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>From
                  <InfoTip label="Point to point">Road distance and path between two establishments. Click two markers on the map, or choose them here.</InfoTip>
                </label>
                <select id="p2p-from" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={p2pFrom ?? ""}
                  onChange={e => { setP2pFrom(e.target.value ? Number(e.target.value) : null); setP2p(null); }}>
                  <option value="">Select establishment</option>
                  {all.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div>
                <label className="t-label" htmlFor="p2p-to">To</label>
                <select id="p2p-to" className="ws-select" style={{ width: "100%", marginTop: 4 }} value={p2pTo ?? ""}
                  onChange={e => { setP2pTo(e.target.value ? Number(e.target.value) : null); setP2p(null); }}>
                  <option value="">Select establishment</option>
                  {all.filter(e => e.id !== p2pFrom).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <Button variant="primary" icon={Route} loading={computing} disabled={!p2pFrom || !p2pTo} onClick={computeP2P}>Get road distance</Button>
              {error && <ErrorState message={error} />}
            </section>
          )}

          {mode === "history" && (
            <section aria-label="Route history" style={{ display: "grid", gap: 8 }}>
              {saved.error ? <ErrorState message={saved.error} onRetry={saved.reload} />
                : !saved.data ? <Skeleton height={160} />
                : !savedList.length ? (
                  <EmptyState title="No saved routes">Computed multi-stop routes and saved collector trips appear here.</EmptyState>
                ) : (
                  <ul className="lc-list">
                    {savedList.map(r => (
                      <li key={r.id}>
                        <ListCard name={r.name} icon={Route}
                          id={`#${r.id} · ${fmtDate(r.created_at)} · ${r.total_establishments} stops`}
                          selected={loadedId === r.id} onClick={() => loadSaved(r)}
                          title={`${r.name} · ${fmt(r.total_wco_liters, 0)} L/week estimated potential · ${loadedId === r.id ? "shown on the map" : "click to show on the map"}`}
                          value={fmt(r.total_distance_km, 1)} unit="km"
                          extra={canEdit ? <IconButton size="sm" variant="ghost" icon={Trash2} label={`Delete ${r.name} from history`}
                            onClick={(ev: React.MouseEvent) => { ev.stopPropagation(); deleteSaved(r); }} /> : undefined} />
                      </li>
                    ))}
                  </ul>
                )}
            </section>
          )}
        </div>
      </DocPanel>

      {/* Floating summary card for the active planner result. */}
      {showPlanner && result && (
        <InfoSheet className="ws-summary" title="Collection route" icon={Route} label="Route summary"
          folded={summaryFolded} onToggle={() => setSummaryFolded()}
          info={<InfoTip label="About this route">
            From {result.depot_name} and back. Distances: {result.distance_basis === "straight_line" ? "straight-line" : result.distance_basis === "mixed" ? "road, some legs straight-line" : "road (OSRM)"}.
            Duration assumes an average speed. Potential is the estimated weekly WCO of the stops (modeled), not a collected volume.
            Order: {result.algorithm}.
            {result.computation_time_ms > 0 ? ` Computed in ${result.computation_time_ms} ms.` : " Loaded from history."}
          </InfoTip>}
          aside={<IconButton size="sm" icon={X} label="Clear route" onClick={() => { setResult(null); setLoadedId(null); }} />}>
          <div className="stat-grid stat-grid--3">
            <StatTile variant="flat" label="Distance" value={fmtKm(result.total_distance_km)} unit="km"
              chip={<ProvenanceChip kind={distKind} detail={distKind === "mixed" ? `${straightLegs} of ${result.stops.length} legs to a stop are straight-line.` : undefined} />}
              meta={distKind === "mixed" ? <><b>{straightLegs}</b> straight-line leg{straightLegs !== 1 ? "s" : ""}</> : undefined} />
            <StatTile variant="flat" label="Duration" value={formatMinutes(result.estimated_duration_min)}
              chip={<ProvenanceChip kind="estimate" detail="Route distance at an assumed average speed; no time at the stops is included." />} />
            <StatTile variant="flat" emph label="Est. potential" value={fmtLTotal(result.total_wco_liters)} unit="L/week"
              chip={<ProvenanceChip kind="modeled" detail="The stops' estimated weekly WCO, not a collected volume." />} />
          </div>
          <p className="t-meta" style={{ margin: "8px 0 0" }}>Nearest-neighbour order: quick and usually reasonable, not guaranteed to be the shortest tour.</p>
          {result.stops.length > 0 && (() => {
            // Return leg = total − distance to the last stop (frontend calculation on the route response).
            const last = result.stops[result.stops.length - 1];
            const back = Math.max(0, result.total_distance_km - last.cumulative_distance_km);
            const legs = [...result.stops.map(s => s.leg_distance_km), ...(back > 0.005 ? [back] : [])];
            const straight = distKind !== "road";
            return (
              <section className="grp" style={{ marginTop: 12 }}>
                <h2 className="t-label grp__label">{result.stops.length} stops · legs in km <ProvenanceChip kind={distKind} /></h2>
                <div className="box">
                  <StopTimeline stops={result.stops.map(s => s.name)} legsKm={legs} provenance={straight ? "straight" : "road"}
                    startLabel={result.depot_name} endLabel={back > 0.005 ? result.depot_name : undefined} />
                </div>
              </section>
            );
          })()}
          {result.warnings?.map(w => <div key={w} className="t-meta" role="note" style={{ marginTop: 4 }}>{w}</div>)}
          <div className="btn-equal" style={{ marginTop: 10 }}>
            <Button size="sm" variant="primary" icon={Navigation} disabled={!result.stops.length} onClick={() => navigateTour(result)}>Start navigation</Button>
            <Button size="sm" icon={FileDown} loading={printing} onClick={exportPDF}>Export PDF</Button>
          </div>
        </InfoSheet>
      )}
      {mode === "p2p" && p2p && fromE && toE && (
        <InfoSheet className="ws-summary" title="Road distance" icon={Route}
          folded={summaryFolded} onToggle={() => setSummaryFolded()}
          info={<InfoTip label="About this distance">
            Road distance from OSRM{p2p.geometry && p2p.geometry.length > 1 ? "" : " (no road geometry returned, so no path is drawn)"}. Time is an estimate at {P2P_SPEED_KMH} km/h.
          </InfoTip>}
          aside={<IconButton size="sm" icon={X} label="Clear" onClick={() => setP2p(null)} />}>
          <div className="isheet__lead">{fromE.name} <span aria-hidden>→</span><span className="sr-only">to</span> {toE.name}</div>
          <div className="stat-grid stat-grid--2">
            <StatTile variant="flat" emph label="Distance" value={fmtKm(p2p.distance_m / 1000)} unit="km" chip={<ProvenanceChip kind={p2p.geometry && p2p.geometry.length > 1 ? "road" : "straight"} />} />
            <StatTile variant="flat" label={`At ${P2P_SPEED_KMH} km/h`} value={fmtMin(p2p.distance_m / 1000 / P2P_SPEED_KMH * 60)} unit="min" />
          </div>
        </InfoSheet>
      )}

      {/* PDF: an off-screen, print-sized copy (the shared map never resizes). */}
      {printing && result && (
        <div id="route-print-area" className="wco-print-copy" aria-hidden>
          <h1 style={{ fontSize: 16, margin: "0 0 2px" }}>WCO collection route: {result.depot_name}</h1>
          <div style={{ fontSize: 11, marginBottom: 8 }}>
            {result.total_establishments} stops · {result.total_distance_km} km · {formatMinutes(result.estimated_duration_min)} estimated ·{" "}
            {fmt(result.total_wco_liters, 1)} L/week estimated potential · {result.algorithm}
          </div>
          <RouteMap depotLat={result.depot_lat} depotLng={result.depot_lng} depotName={result.depot_name}
            stops={result.stops} geometry={result.geometry} printMode onReady={() => routeReady.current()} />
          <StopTable r={result} />
        </div>
      )}

      {navIntent && <LiveNavigation intent={navIntent} onExit={() => setNavIntent(null)} />}
    </>
  );
}

function StopTable({ r }: { r: RouteResult }) {
  return <SharedStopTable stops={r.stops} depotName={r.depot_name} totalKm={r.total_distance_km} />;
}
