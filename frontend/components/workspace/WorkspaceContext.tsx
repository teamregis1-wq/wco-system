"use client";

/**
 * State shared by the workspace shell and the module pages inside it:
 * the single Leaflet map, the selected establishment, the layer registry,
 * the establishment counts shown in the status bar, and extra palette actions.
 *
 * Fast-changing values (cursor, view) live in lib/map/map-stores.ts instead.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Map as LeafletMap } from "leaflet";
import type { IconType } from "@/components/ui/icon";
import { getPrefs } from "@/lib/prefs";

export interface LayerDef {
  id: string;
  label: string;
  visible: boolean;
  /** Shown in the layer menu, e.g. "/gis/kde · relative density". */
  source?: string;
}

export interface PaletteAction {
  id: string;
  label: string;
  group: string;
  icon?: IconType;
  shortcut?: string;
  run: () => void;
}

export interface Counts { inView: number; filtered: number; total: number }

interface WorkspaceState {
  map: LeafletMap | null;
  setMap: (m: LeafletMap | null) => void;
  /** Smoothly move the shared map. */
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  fitBounds: (points: [number, number][], maxZoom?: number) => void;

  selectedId: number | null;
  select: (id: number | null) => void;

  layers: LayerDef[];
  /** Modules declare their layers; visibility is kept for the session. */
  registerLayers: (defs: LayerDef[]) => void;
  setLayerVisible: (id: string, visible: boolean) => void;

  markerColor: "class" | "gi";
  setMarkerColor: (c: "class" | "gi") => void;

  counts: Counts | null;
  setCounts: (c: Counts | null) => void;

  actions: PaletteAction[];
  /** Module-specific palette actions; returns an unregister function. */
  registerActions: (owner: string, actions: PaletteAction[]) => () => void;

  /** Compare tray: 2–4 pinned establishments (ids, in pin order). */
  compare: number[];
  addCompare: (id: number) => boolean;
  removeCompare: (id: number) => void;
  setCompare: (ids: number[]) => void;
}

export const COMPARE_MAX = 4;

const Ctx = createContext<WorkspaceState | null>(null);

// v3: one establishment point layer, drawn by "Colour by" (type / Gi* hotspot); the separate
// "hotspots" layer is gone, so older saved choices are not reused.
const LAYER_KEY = "atlas.layers.v3";
// v2: "Colour by" defaults to Establishment type (Design Update 4); older session choices are not reused.
const COLOR_KEY = "atlas.markerColor.v2";

function storedVisibility(): Record<string, boolean> {
  try { return JSON.parse(sessionStorage.getItem(LAYER_KEY) ?? "{}"); } catch { return {}; }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [map, setMap] = useState<LeafletMap | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [layers, setLayers] = useState<LayerDef[]>([]);
  const [markerColor, setMarkerColorState] = useState<"class" | "gi">("class");
  const [counts, setCounts] = useState<Counts | null>(null);
  const [actionSets, setActionSets] = useState<Record<string, PaletteAction[]>>({});

  useEffect(() => {
    try {
      const c = sessionStorage.getItem(COLOR_KEY);
      if (c === "class" || c === "gi") setMarkerColorState(c);
      else setMarkerColorState(getPrefs().markerColor);     // Settings → default colouring
    } catch { /* ignore */ }
  }, []);

  const flyTo = useCallback((lat: number, lng: number, zoom?: number) => {
    if (!map) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.flyTo([lat, lng], zoom ?? Math.max(map.getZoom(), 16), { animate: !reduce, duration: reduce ? 0 : 0.6 });
  }, [map]);

  const fitBounds = useCallback((points: [number, number][], maxZoom = 16) => {
    if (!map || !points.length) return;
    const lats = points.map(p => p[0]), lngs = points.map(p => p[1]);
    map.fitBounds([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
                  { padding: [60, 60], maxZoom, animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
  }, [map]);

  const registerLayers = useCallback((defs: LayerDef[]) => {
    const stored = storedVisibility();
    setLayers(defs.map(d => ({ ...d, visible: stored[d.id] ?? d.visible })));
  }, []);

  const setLayerVisible = useCallback((id: string, visible: boolean) => {
    setLayers(prev => {
      const next = prev.map(l => (l.id === id ? { ...l, visible } : l));
      try {
        const v = storedVisibility();
        v[id] = visible;
        sessionStorage.setItem(LAYER_KEY, JSON.stringify(v));
      } catch { /* ignore */ }
      return next;
    });
  }, []);

  const setMarkerColor = useCallback((c: "class" | "gi") => {
    setMarkerColorState(c);
    try { sessionStorage.setItem(COLOR_KEY, c); } catch { /* ignore */ }
  }, []);

  const registerActions = useCallback((owner: string, list: PaletteAction[]) => {
    setActionSets(prev => ({ ...prev, [owner]: list }));
    return () => setActionSets(prev => {
      const next = { ...prev };
      delete next[owner];
      return next;
    });
  }, []);

  const actions = useMemo(() => Object.values(actionSets).flat(), [actionSets]);

  const [compare, setCompareState] = useState<number[]>([]);
  const compareRef = useRef<number[]>([]);
  const commitCompare = useCallback((next: number[]) => { compareRef.current = next; setCompareState(next); }, []);
  const setCompare = useCallback((ids: number[]) => {
    commitCompare(Array.from(new Set(ids)).slice(0, COMPARE_MAX));
  }, [commitCompare]);
  /** Returns false when already pinned or the tray is full. */
  const addCompare = useCallback((id: number) => {
    const cur = compareRef.current;
    if (cur.includes(id) || cur.length >= COMPARE_MAX) return false;
    commitCompare([...cur, id]);
    return true;
  }, [commitCompare]);
  const removeCompare = useCallback((id: number) => {
    commitCompare(compareRef.current.filter(x => x !== id));
  }, [commitCompare]);

  const value = useMemo<WorkspaceState>(() => ({
    map, setMap, flyTo, fitBounds, selectedId, select: setSelectedId,
    layers, registerLayers, setLayerVisible, markerColor, setMarkerColor,
    counts, setCounts, actions, registerActions, compare, addCompare, removeCompare, setCompare,
  }), [map, flyTo, fitBounds, selectedId, layers, registerLayers, setLayerVisible, markerColor, setMarkerColor,
       counts, actions, registerActions, compare, addCompare, removeCompare, setCompare]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): WorkspaceState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return v;
}
