"use client";

/**
 * Gi* hotspot layer (presentation only; client-only, render inside a react-leaflet map).
 * Shown when "Colour by" is Hotspot; never together with the establishment-type layer.
 *
 * - Flat halo markers (lib/map/flat-marker.ts): each point is a ring (ring pane, below) and a
 *   flat disc (disc pane, above), so rings never cover another marker's disc. Disc colour =
 *   Gi* class, size = the zoom row's disc (lib/map/markerScale.ts) × 1.1 / 1.0 / 0.9 for 99 / 95 / 90 %;
 *   not significant = small dot, no rings. Sizes follow the zoom through CSS variables (no icon rebuilds).
 * - Clustering with supercluster, ONE INDEX PER Gi* CLASS (hot and cold never merge); the
 *   indexes rebuild only when the data or filters change; pan/zoom only queries them.
 *   Clusters: sized by count bucket and zoom (max 30 px), number inside, click zooms in.
 * - Markers are added/removed imperatively; panning or zooming never re-renders React per marker.
 * - One info card (HotspotCard): hover = preview after 120 ms (pointer devices),
 *   click / tap / Enter / Space = pinned and the marker is selected (disc 1.25, stronger rings,
 *   raised). The card follows the marker and stays inside the safe map area.
 * - Name labels at zoom ≥ 17 for the selected, hovered and top-10-by-WCO markers in view.
 * - Pulse on Hot 99 % only, at zoom ≥ 14; off when more than 60 are in view, under reduced motion and in print.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import L from "leaflet";
import Supercluster from "supercluster";
import { clusterStyle, discNumber, hotspotKey, hotspotKeyStyle } from "@/lib/map/hotspot";
import {
  DISC_PANE, RING_PANE, discIcon, discRadius, ensurePanes, flatZ, hasRings, ringIcon, setRingHover, type FlatStyle,
} from "@/lib/map/flat-marker";
import { LABEL_MIN_ZOOM, discAt } from "@/lib/map/markerScale";
import { hotspotPalette, type HotspotKey } from "@/lib/ui/tokens";
import { HotspotCard, type HotspotDatum } from "@/components/map/HotspotCard";

export type MarkerLabelMode = "none" | "rank" | "week";

const PULSE_MAX_IN_VIEW = 60;
const LABEL_ZOOM = LABEL_MIN_ZOOM;
const HOVER_DELAY = 120;
const CARD_OFFSET = 14;
/** Clusters form up to this zoom; from CLUSTER_MAX_ZOOM + 1 every establishment is drawn. */
const CLUSTER_MAX_ZOOM = 15;
const CLUSTER_RADIUS = 48;

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(s: string): number {
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
    if (measureCtx) {
      const fam = getComputedStyle(document.documentElement).getPropertyValue("--atlas-font-sans").trim() || "sans-serif";
      measureCtx.font = `600 12.5px ${fam}, system-ui, sans-serif`;
    }
  }
  return measureCtx ? measureCtx.measureText(s).width : s.length * 7;
}

function cssPx(name: string, fallback: number): number {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
}

const baseZ = (key: HotspotKey) => (key === "hot99" ? 300 : key === "ns" ? -200 : 100);

/** A point marker: disc (interactive) + ring (halo, below all discs). */
type Entry = { m: L.Marker; r: L.Marker | null; s: FlatStyle; key: HotspotKey; d: HotspotDatum };
type PointProps = { id: number };

interface Props {
  points: HotspotDatum[];
  /** Show "Not significant" establishments as 8 px dots. */
  showNs?: boolean;
  labelMode?: MarkerLabelMode;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  onDetails?: (id: number) => void;
  onRoute?: (id: number) => void;
  routeLabel?: string;
}

export default function HotspotLayer({ points, showNs = false, labelMode = "none", selectedId, onSelect, onDetails, onRoute, routeLabel }: Props) {
  const map = useMap();
  ensurePanes(map);
  const pointGroup = useRef<L.LayerGroup | null>(null);
  const clusterGroup = useRef<L.LayerGroup | null>(null);
  const entries = useRef(new Map<number, Entry>());
  const onMap = useRef(new Set<number>());
  const hovered = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const cardEl = useRef<HTMLDivElement | null>(null);
  const [card, setCard] = useState<{ id: number; mode: "preview" | "pinned" } | null>(null);
  const cardRef = useRef(card);
  cardRef.current = card;
  const selRef = useRef(selectedId);
  selRef.current = selectedId;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const shown = useMemo(() => points.filter(p => {
    const k = hotspotKey(p.category);
    return k && (showNs || k !== "ns");
  }), [points, showNs]);
  const rank = useMemo(() => {
    const r = new Map<number, number>();
    [...points].filter(p => p.avgLiters != null).sort((a, b) => b.avgLiters! - a.avgLiters!).forEach((p, i) => r.set(p.id, i + 1));
    return r;
  }, [points]);

  // One supercluster index per Gi* class: rebuilt only when the data or filters change.
  const indexes = useMemo(() => {
    const byKey = new Map<HotspotKey, Supercluster<PointProps>>();
    const groups = new Map<HotspotKey, HotspotDatum[]>();
    shown.forEach(p => { const k = hotspotKey(p.category)!; groups.set(k, [...(groups.get(k) ?? []), p]); });
    groups.forEach((list, k) => {
      const idx = new Supercluster<PointProps>({ radius: CLUSTER_RADIUS, maxZoom: CLUSTER_MAX_ZOOM, minPoints: 2 });
      idx.load(list.map(p => ({ type: "Feature", properties: { id: p.id }, geometry: { type: "Point", coordinates: [p.lng, p.lat] } })));
      byKey.set(k, idx);
    });
    return byKey;
  }, [shown]);

  const styleFor = useCallback((d: HotspotDatum, selected: boolean): FlatStyle => {
    const key = hotspotKey(d.category)!;
    const label = labelMode === "rank" ? String(rank.get(d.id) ?? "")
      : labelMode === "week" && d.avgLiters != null ? discNumber(d.avgLiters) : "";
    return hotspotKeyStyle(key, { label, state: selected ? "selected" : "normal" });
  }, [labelMode, rank]);

  // ── Card placement (direct DOM writes; no React state on map move) ─────────
  const placeCard = useCallback(() => {
    const el = cardEl.current, c = cardRef.current;
    if (!el || !c) return;
    const e = entries.current.get(c.id);
    if (!e) return;
    const p = map.latLngToContainerPoint([e.d.lat, e.d.lng]);
    const rect = map.getContainer().getBoundingClientRect();
    const left = Math.max(cssPx("--atlas-safe-left", 76), cssPx("--atlas-doc-right", 0) + 12) - rect.left;
    const top = cssPx("--atlas-safe-top", 76) - rect.top;
    const right = rect.width - cssPx("--atlas-safe-right", 60);
    const bottom = rect.height - 26 - 12;
    const w = el.offsetWidth, h = el.offsetHeight;
    const r = discRadius(e.m) + CARD_OFFSET;
    let x = p.x + r, y = p.y - h / 2;
    if (x + w > right) x = p.x - r - w;
    if (x < left) x = Math.min(Math.max(left, p.x - w / 2), right - w);
    if (y < top) y = top;
    if (y + h > bottom) y = Math.max(top, bottom - h);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.style.visibility = p.x < -40 || p.y < -40 || p.x > rect.width + 40 || p.y > rect.height + 40 ? "hidden" : "visible";
  }, [map]);

  const closeCard = useCallback((returnFocus: boolean) => {
    const c = cardRef.current;
    setCard(null);
    if (c?.mode === "pinned") {
      onSelectRef.current(null);
      if (returnFocus) (entries.current.get(c.id)?.m.getElement() as HTMLElement | undefined)?.focus();
    }
  }, []);

  const pin = useCallback((id: number) => {
    setCard({ id, mode: "pinned" });
    onSelectRef.current(id);
  }, []);

  // ── Name labels (zoom ≥ 17) with collision avoidance ─────────────────────
  const updateLabels = useCallback(() => {
    const vis = Array.from(onMap.current).map(id => entries.current.get(id)!).filter(Boolean);
    const show = new Set<number>();
    if (map.getZoom() >= LABEL_ZOOM) {
      const b = map.getBounds();
      const inView = vis.filter(e => b.contains(e.m.getLatLng()));
      const ordered: Entry[] = [];
      const push = (e?: Entry) => { if (e && onMap.current.has(e.d.id) && !ordered.includes(e)) ordered.push(e); };
      push(entries.current.get(selRef.current ?? -1));
      push(entries.current.get(hovered.current ?? -1));
      inView.filter(e => e.d.avgLiters != null).sort((a, c) => c.d.avgLiters! - a.d.avgLiters!).slice(0, 10).forEach(push);
      const taken: { x1: number; y1: number; x2: number; y2: number }[] = [];
      for (const e of ordered) {
        const p = map.latLngToContainerPoint(e.m.getLatLng());
        const x1 = p.x + discAt(map.getZoom(), e.s.k) / 2 + 10, w = textWidth(e.d.name);
        const box = { x1, y1: p.y - 9, x2: x1 + w, y2: p.y + 9 };
        if (taken.some(t => box.x1 < t.x2 && box.x2 > t.x1 && box.y1 < t.y2 && box.y2 > t.y1)) continue;
        taken.push(box);
        show.add(e.d.id);
      }
    }
    entries.current.forEach(e => {
      const has = !!e.m.getTooltip();
      if (show.has(e.d.id) && !has) {
        e.m.bindTooltip(e.d.name, { permanent: true, direction: "right", className: "hs-label", interactive: false,
                                    offset: [discAt(map.getZoom(), e.s.k) / 2 + 6, 0], opacity: 1 }).openTooltip();
      } else if (!show.has(e.d.id) && has) e.m.unbindTooltip();
    });
  }, [map]);

  // Pulse limit: more than 60 Hot 99 % markers in view → no pulse.
  const updatePulse = useCallback(() => {
    const b = map.getBounds();
    let n = 0;
    onMap.current.forEach(id => { const e = entries.current.get(id); if (e?.key === "hot99" && b.contains(e.m.getLatLng())) n++; });
    map.getContainer().classList.toggle("hs-layer-nopulse", n > PULSE_MAX_IN_VIEW);
  }, [map]);

  const addEntry = (e: Entry, g: L.LayerGroup) => { e.r?.addTo(g); e.m.addTo(g); };
  const removeEntry = (e: Entry, g: L.LayerGroup) => { if (e.r) g.removeLayer(e.r); g.removeLayer(e.m); };

  // ── Query the indexes for the current view ────────────────────────────────
  const render = useCallback(() => {
    const pg = pointGroup.current, cg = clusterGroup.current;
    if (!pg || !cg) return;
    const b = map.getBounds().pad(0.25);
    const bbox: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const zoom = Math.round(map.getZoom());
    const want = new Set<number>();
    cg.clearLayers();
    indexes.forEach((idx, key) => {
      const pal = hotspotPalette[key];
      for (const f of idx.getClusters(bbox, zoom)) {
        const props = f.properties as Supercluster.ClusterProperties & PointProps;
        if (!props.cluster) { want.add(props.id); continue; }
        const n = props.point_count;
        const [lng, lat] = f.geometry.coordinates;
        const s = clusterStyle(key, n);
        const z = baseZ(key) + 100;
        const ring = L.marker([lat, lng], { pane: RING_PANE, icon: ringIcon(s), interactive: false, keyboard: false, zIndexOffset: z });
        const cm = L.marker([lat, lng], { pane: DISC_PANE, icon: discIcon(s), keyboard: true, zIndexOffset: z });
        cm.bindTooltip(`<strong>${n} establishments · ${pal.label}</strong><br>Click to zoom in`,
          { direction: "top", offset: [0, -10], className: "hs-cluster-tip" });
        const zoomIn = () => map.flyTo([lat, lng], Math.min(idx.getClusterExpansionZoom(props.cluster_id), 18),
          { animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches });
        cm.on("click", e => { L.DomEvent.stopPropagation(e); zoomIn(); });
        cm.on("mouseover", () => setRingHover(ring, true));
        cm.on("mouseout", () => setRingHover(ring, false));
        cm.on("add", () => {
          const el = cm.getElement();
          if (!el) return;
          el.setAttribute("aria-label", `${n} establishments, ${pal.label}, click to zoom in`);
          el.setAttribute("role", "button");
          el.addEventListener("keydown", ev => { if (ev.key === " ") { ev.preventDefault(); zoomIn(); } });
        });
        ring.addTo(cg); cm.addTo(cg);
      }
    });
    if (selRef.current != null && entries.current.has(selRef.current)) want.add(selRef.current);
    onMap.current.forEach(id => { if (!want.has(id)) { const e = entries.current.get(id); if (e) removeEntry(e, pg); onMap.current.delete(id); } });
    want.forEach(id => { if (!onMap.current.has(id)) { const e = entries.current.get(id); if (e) { addEntry(e, pg); onMap.current.add(id); } } });
    updateLabels();
    updatePulse();
  }, [map, indexes, updateLabels, updatePulse]);

  // ── Create the point markers when the data, filters or label mode change ──
  useEffect(() => {
    const pg = L.layerGroup().addTo(map);
    const cg = L.layerGroup().addTo(map);
    pointGroup.current = pg; clusterGroup.current = cg;
    const reg = entries.current;
    const visibleIds = onMap.current;
    reg.clear(); visibleIds.clear();
    const hoverCapable = window.matchMedia("(hover: hover)").matches;
    for (const d of shown) {
      const key = hotspotKey(d.category)!;
      const s = styleFor(d, d.id === selRef.current);
      const pal = hotspotPalette[key];
      const z = flatZ(s, baseZ(key));
      const r = hasRings(s) ? L.marker([d.lat, d.lng], { pane: RING_PANE, icon: ringIcon(s), interactive: false, keyboard: false, zIndexOffset: z }) : null;
      const m = L.marker([d.lat, d.lng], { pane: DISC_PANE, icon: discIcon(s), keyboard: true, zIndexOffset: z });
      const entry: Entry = { m, r, s, key, d };
      m.on("add", () => {
        const el = m.getElement();
        if (!el || el.dataset.hsBound) return;
        el.dataset.hsBound = "1";
        el.setAttribute("aria-label", `${d.name}, ${pal.label}`);
        el.setAttribute("role", "button");
        el.addEventListener("keydown", ev => { if (ev.key === " ") { ev.preventDefault(); pin(d.id); } });
      });
      m.on("click", e => { L.DomEvent.stopPropagation(e); pin(d.id); });
      m.on("mouseover", () => setRingHover(entry.r, true));
      m.on("mouseout", () => setRingHover(entry.r, false));
      if (hoverCapable) {
        m.on("mouseover", () => {
          hovered.current = d.id;
          if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
          hoverTimer.current = window.setTimeout(() => {
            if (cardRef.current?.mode !== "pinned") setCard({ id: d.id, mode: "preview" });
          }, HOVER_DELAY);
          updateLabels();
        });
        m.on("mouseout", () => {
          if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
          hovered.current = null;
          if (cardRef.current?.mode === "preview") setCard(null);
          updateLabels();
        });
      }
      reg.set(d.id, entry);
    }
    render();
    return () => { pg.remove(); cg.remove(); reg.clear(); visibleIds.clear(); pointGroup.current = null; clusterGroup.current = null; };
  }, [map, shown, styleFor, pin, updateLabels, render]);

  // Selection from outside (list cards, Inspector) or from the card: restyle the affected markers.
  const lastSel = useRef<number | null>(null);
  useEffect(() => {
    const pg = pointGroup.current;
    for (const id of [lastSel.current, selectedId]) {
      const e = id != null ? entries.current.get(id) : undefined;
      if (!e) continue;
      const s = styleFor(e.d, id === selectedId);
      const z = flatZ(s, baseZ(e.key));
      e.s = s;
      e.m.setIcon(discIcon(s)); e.m.setZIndexOffset(z);
      if (e.r) { e.r.setIcon(ringIcon(s)); e.r.setZIndexOffset(z); }
      else if (hasRings(s)) {
        e.r = L.marker(e.m.getLatLng(), { pane: RING_PANE, icon: ringIcon(s), interactive: false, keyboard: false, zIndexOffset: z });
        if (pg && onMap.current.has(e.d.id)) e.r.addTo(pg);
      }
    }
    lastSel.current = selectedId;
    const c = cardRef.current;
    if (c?.mode === "pinned" && c.id !== selectedId) setCard(selectedId != null && entries.current.has(selectedId) ? { id: selectedId, mode: "pinned" } : null);
    render();
  }, [selectedId, styleFor, render]);

  useEffect(() => {
    const onMove = () => placeCard();
    const onEnd = () => { render(); placeCard(); };
    const onMapClick = () => { if (cardRef.current?.mode === "pinned") closeCard(false); };
    map.on("move zoom", onMove);
    map.on("moveend zoomend", onEnd);
    map.on("click", onMapClick);
    return () => { map.off("move zoom", onMove); map.off("moveend zoomend", onEnd); map.off("click", onMapClick); };
  }, [map, placeCard, render, closeCard]);

  useEffect(() => {
    if (!card) return;
    placeCard();
    if (card.mode !== "pinned") return;
    if (cardEl.current) { L.DomEvent.disableClickPropagation(cardEl.current); L.DomEvent.disableScrollPropagation(cardEl.current); }
    cardEl.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); closeCard(true); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [card, placeCard, closeCard]);

  useEffect(() => () => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    map.getContainer().classList.remove("hs-layer-nopulse");
  }, [map]);

  const d = card ? entries.current.get(card.id)?.d : undefined;
  if (!card || !d) return null;
  return createPortal(
    <HotspotCard ref={cardEl} d={d} mode={card.mode} style={{ left: -9999, top: -9999 }}
      onClose={() => closeCard(true)}
      onDetails={onDetails ? () => onDetails(d.id) : undefined}
      onRoute={onRoute ? () => onRoute(d.id) : undefined} routeLabel={routeLabel} />,
    map.getContainer(),
  );
}
