"use client";

/**
 * GIS Explorer interaction state: active tool, multi-selection, measurement,
 * dropped pin, drawn area (+ "filter to area"), class filter, layer opacity,
 * an in-map road route, and which panels are open.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { LatLng } from "@/lib/map/geo-tools";
import type { PointToPointRoutesResponse, RouteChoice } from "@/lib/routing/collector-types";

export type Tool = "select" | "pan" | "measure" | "pin" | "area";
export type AreaShape = "polygon" | "rectangle";
/** Quick filter from the chip row: Gi* hot spots, or establishments with missing data. */
export type QuickFilter = "all" | "hot" | "missing";

export interface RouteState {
  from: LatLng;
  toId: number;
  data: PointToPointRoutesResponse | null;
  loading: boolean;
  error: string | null;
  choice: RouteChoice;
}

interface ExplorerState {
  tool: Tool;
  setTool: (t: Tool) => void;
  areaShape: AreaShape;
  setAreaShape: (s: AreaShape) => void;

  multi: Set<number>;
  toggleMulti: (id: number) => void;
  setMulti: (ids: number[]) => void;

  measure: LatLng[];
  setMeasure: (pts: LatLng[]) => void;
  measureDone: boolean;
  setMeasureDone: (d: boolean) => void;

  pin: LatLng | null;
  setPin: (p: LatLng | null) => void;

  /** Vertices being drawn (not yet closed). */
  drawing: LatLng[];
  setDrawing: (pts: LatLng[]) => void;
  area: LatLng[] | null;
  setArea: (a: LatLng[] | null) => void;
  areaFilter: boolean;
  setAreaFilter: (on: boolean) => void;

  quick: QuickFilter;
  setQuick: (q: QuickFilter) => void;

  hiddenClasses: Set<string>;
  toggleClass: (cls: string) => void;
  setHiddenClasses: (cls: string[]) => void;

  opacity: { markers: number; heat: number };
  setOpacity: (k: "markers" | "heat", v: number) => void;

  route: RouteState | null;
  setRoute: (r: RouteState | null | ((prev: RouteState | null) => RouteState | null)) => void;

  layersPanel: boolean;
  setLayersPanel: (open: boolean) => void;
}

const Ctx = createContext<ExplorerState | null>(null);

export function ExplorerProvider({ children }: { children: ReactNode }) {
  const [tool, setTool] = useState<Tool>("select");
  const [areaShape, setAreaShape] = useState<AreaShape>("polygon");
  const [multi, setMultiState] = useState<Set<number>>(new Set());
  const [measure, setMeasure] = useState<LatLng[]>([]);
  const [measureDone, setMeasureDone] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [drawing, setDrawing] = useState<LatLng[]>([]);
  const [area, setArea] = useState<LatLng[] | null>(null);
  const [areaFilter, setAreaFilter] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [quick, setQuick] = useState<QuickFilter>("all");
  const [opacity, setOpacityState] = useState({ markers: 0.95, heat: 0.8 });
  const [route, setRoute] = useState<RouteState | null>(null);
  // Closed by default: the full map shows; the layer tile, the tool dock or L opens it (Update 5).
  const [layersPanel, setLayersPanel] = useState(false);

  const toggleMulti = useCallback((id: number) => setMultiState(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const setMulti = useCallback((ids: number[]) => setMultiState(new Set(ids)), []);
  const toggleClass = useCallback((cls: string) => setHidden(prev => {
    const next = new Set(prev);
    if (next.has(cls)) next.delete(cls); else next.add(cls);
    return next;
  }), []);
  const setHiddenClasses = useCallback((cls: string[]) => setHidden(new Set(cls)), []);
  const setOpacity = useCallback((k: "markers" | "heat", v: number) =>
    setOpacityState(prev => ({ ...prev, [k]: Math.max(0.1, Math.min(1, v)) })), []);

  const value = useMemo<ExplorerState>(() => ({
    tool, setTool, areaShape, setAreaShape, multi, toggleMulti, setMulti,
    measure, setMeasure, measureDone, setMeasureDone, pin, setPin,
    drawing, setDrawing, area, setArea, areaFilter, setAreaFilter,
    quick, setQuick, hiddenClasses: hidden, toggleClass, setHiddenClasses, opacity, setOpacity,
    route, setRoute, layersPanel, setLayersPanel,
  }), [tool, areaShape, multi, toggleMulti, setMulti, measure, measureDone, pin, drawing, area, areaFilter,
       quick, hidden, toggleClass, setHiddenClasses, opacity, setOpacity, route, layersPanel]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useExplorer(): ExplorerState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useExplorer must be used inside <ExplorerProvider>");
  return v;
}
