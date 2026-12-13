"use client";

/**
 * GIS Explorer "Export map (PDF)": prints what the map shows (the filtered establishments as
 * flat halo markers in the current "Colour by" mode, plus the KDE layer if it is on) on
 * a separate off-screen A4 map (PrintMapSheet), so the shared map never moves.
 * Client-only. Trigger with requestMapPdf() (lib/map/map-pdf) from anywhere in the Explorer.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { atlasHeat, gridToDataUrl } from "@/lib/map/kde";
import { useKde } from "@/lib/data";
import { deferred, printWhenReady } from "@/lib/ui/print";
import { MAP_PDF_EVENT } from "@/lib/map/map-pdf";
import { classLabel, hotspotPalette, type HotspotKey } from "@/lib/ui/tokens";
import { HOTSPOT_ORDER, hotspotKey, hotspotKeyStyle, typeStyle } from "@/lib/map/hotspot";
import { TYPE_ORDER } from "@/components/map/HotspotLegend";
import { usePrefs } from "@/lib/prefs";
import PrintMapSheet, { type LegendItem, type SheetMarker } from "@/components/map/PrintMapSheet";
import { toast } from "@/components/layout/Toast";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useFilteredPoints } from "@/components/workspace/explorer/useFilteredPoints";

const EVENT = MAP_PDF_EVENT;

export default function MapPdf() {
  const { layers, markerColor } = useWorkspace();
  const { filtered, all } = useFilteredPoints();
  const heatOn = layers.find(l => l.id === "heat")?.visible ?? false;
  const markersOn = layers.find(l => l.id === "establishments")?.visible ?? true;
  const prefs = usePrefs();
  const kde = useKde(heatOn);
  const [printing, setPrinting] = useState(false);
  const ready = useRef<() => void>(() => {});
  const busy = useRef(false);

  const kdeUrl = useMemo(() => (heatOn && kde.data?.grid?.length ? gridToDataUrl(kde.data.grid, atlasHeat) : ""), [heatOn, kde.data]);

  useEffect(() => {
    function start() {
      if (busy.current) return;
      if (!filtered.length) { toast("No establishments are shown on the map, so there is nothing to print.", "warning"); return; }
      busy.current = true;
      const { promise, resolve } = deferred();
      ready.current = resolve;
      setPrinting(true);
      void printWhenReady(promise, () => { setPrinting(false); busy.current = false; }, {
        bodyClass: "wco-sheet-printing", pageCss: "@page { size: A4 portrait; margin: 0.5in; }",
      });
    }
    window.addEventListener(EVENT, start);
    return () => window.removeEventListener(EVENT, start);
  }, [filtered.length]);

  if (!printing) return null;
  // Same as on screen: "Colour by" decides the ONE point layer (never both).
  const gi = markerColor === "gi";
  const counts = Object.fromEntries(HOTSPOT_ORDER.map(k => [k, 0])) as Record<HotspotKey, number>;
  all.forEach(p => { const k = hotspotKey(p.stats?.category); if (k) counts[k] += 1; });
  const markers: SheetMarker[] = !markersOn ? [] : gi
    ? filtered.flatMap(p => {
        const k = hotspotKey(p.stats?.category);
        if (!k || (k === "ns" && !prefs.hotspotShowNs)) return [];
        return [{ lat: p.latitude, lng: p.longitude, style: hotspotKeyStyle(k), z: k === "hot99" ? 300 : k === "ns" ? -200 : 100 }];
      })
    : filtered.map(p => ({ lat: p.latitude, lng: p.longitude, style: typeStyle(p.type) }));
  const legend: LegendItem[] = !markersOn ? [] : gi
    ? [...HOTSPOT_ORDER.map(k => ({ label: `${hotspotPalette[k].label}: ${counts[k]}`, swatch: hotspotKeyStyle(k), muted: counts[k] === 0 })),
       { label: `No WCO records (not drawn): ${all.filter(p => !p.stats).length}`, text: true }]
    : TYPE_ORDER.map(t => ({ label: classLabel[t] ?? t, swatch: typeStyle(t) }));
  const date = new Date().toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });

  return (
    <PrintMapSheet
      markers={markers}
      kde={kdeUrl && kde.data ? { url: kdeUrl, bounds: [[kde.data.lat_min, kde.data.lng_min], [kde.data.lat_max, kde.data.lng_max]] } : null}
      title={`ATLAS: ${gi ? "Gi* hotspots" : "establishments by type"}`}
      subtitle={`Batangas City · ${date} · ${filtered.length} of ${all.length} establishments shown${kdeUrl ? " · WCO density (KDE) shown" : ""}`}
      legend={legend}
      note={(!markersOn ? "" : gi
        ? "Gi* hotspots: disc colour = Gi* class, disc size = confidence (99 / 95 / 90 %); Getis-Ord Gi* of mean weekly WCO with the server's distance band, unadjusted two-tailed z (99%: z ≥ 2.576, 95%: z ≥ 1.96; cold 95%: z ≤ −1.96). "
        : "Colour = establishment type as registered. ")
        + (kdeUrl ? "The density surface is a volume-weighted kernel density of mean weekly WCO (relative, not L/km²); it shows concentration, not significance. " : "")
        + "Volumes are synthetic estimates (MODELED). Map data © OpenStreetMap contributors."}
      onReady={() => ready.current()}
    />
  );
}
