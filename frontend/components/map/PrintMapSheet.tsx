"use client";

/**
 * Off-screen A4 sheet used only for the GIS Explorer map PDF (flat halo markers, as on screen).
 *
 * It is a separate Leaflet map, sized to the printable page and fitted to every
 * establishment, so the map on screen never moves or resizes during export.
 * `onReady` fires once its tiles have loaded; print CSS in globals.css shows
 * only this sheet while `body.wco-sheet-printing` is set.
 */
import { BasemapTiles } from "@/components/map/BasemapTiles";
import { createPortal } from "react-dom";
import { MapContainer, ImageOverlay, Marker, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { ATLAS_HEAT_LEGEND } from "@/lib/map/kde";
import { DISC_PANE, RING_PANE, discIcon, ensurePanes, hasRings, ringIcon, type FlatStyle } from "@/lib/map/flat-marker";
import { FlatSwatch } from "@/components/map/FlatSwatch";

/** One establishment point, drawn as the same flat halo marker as on screen (no pulse, no label). */
export interface SheetMarker { lat: number; lng: number; style: FlatStyle; z?: number }
/** `swatch`: the legend specimen (flat halo marker); `text`: a text-only entry (no swatch). */
export interface LegendItem { label: string; swatch?: FlatStyle; muted?: boolean; text?: boolean }

/** The two marker panes (rings under discs) on the sheet map. */
function Panes() { ensurePanes(useMap()); return null; }
interface Props {
  markers: SheetMarker[];
  kde: { url: string; bounds: [[number, number], [number, number]] } | null;
  title: string;
  subtitle: string;
  legend: LegendItem[];
  note: string;
  onReady: () => void;
  /** Colours of the density ramp, low → high. */
  kdeLegend?: string[];
}

export default function PrintMapSheet({ markers, kde, title, subtitle, legend, note, onReady, kdeLegend = ATLAS_HEAT_LEGEND }: Props) {
  if (typeof document === "undefined" || !markers.length) return null;
  const pts = markers;
  const lats = pts.map(m => m.lat), lngs = pts.map(m => m.lng);
  const bounds: [[number, number], [number, number]] = [
    [Math.min(...lats) - 0.002, Math.min(...lngs) - 0.002],
    [Math.max(...lats) + 0.002, Math.max(...lngs) + 0.002],
  ];
  const generated = new Date().toLocaleString("en-PH", { year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

  return createPortal(
    <div className="wco-print-sheet" aria-hidden>
      <header style={S.header}>
        <div>
          <div style={S.title}>{title}</div>
          <div style={S.subtitle}>{subtitle}</div>
        </div>
        <div style={S.generated}>Generated {generated}</div>
      </header>

      <div style={S.mapBox}>
        <MapContainer
          bounds={bounds}
          boundsOptions={{ padding: [18, 18] }}
          style={{ width: "100%", height: "100%" }}
          zoomControl={false}
          dragging={false}
          scrollWheelZoom={false}
          doubleClickZoom={false}
          touchZoom={false}
          keyboard={false}
          fadeAnimation={false}
          zoomAnimation={false}
        >
          <BasemapTiles
            eventHandlers={{ load: onReady }}
          />
          {kde && <ImageOverlay url={kde.url} bounds={kde.bounds} opacity={0.6} zIndex={400} interactive={false} />}
          <Panes />
          {markers.map((m, i) => {
            const s = { ...m.style, pulse: false, label: "" };
            return [
              hasRings(s) && <Marker key={`r${i}`} position={[m.lat, m.lng]} pane={RING_PANE} icon={ringIcon(s)} interactive={false} keyboard={false} zIndexOffset={m.z ?? 0} />,
              <Marker key={`d${i}`} position={[m.lat, m.lng]} pane={DISC_PANE} icon={discIcon(s)} interactive={false} keyboard={false} zIndexOffset={m.z ?? 0} />,
            ];
          })}
        </MapContainer>
      </div>

      <footer style={S.footer}>
        <div style={S.legend}>
          {legend.map(l => (
            <span key={l.label} style={{ ...S.legendItem, opacity: l.muted ? 0.5 : 1 }}>
              {l.text || !l.swatch ? null : (
                <span style={{ width: 22, height: 22, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ transform: "scale(0.7)", display: "inline-flex" }}><FlatSwatch style={{ ...l.swatch, pulse: false }} cell={32} /></span>
                </span>
              )}
              {l.label}
            </span>
          ))}
          {kde && (
            <span style={S.legendItem}>
              {/* Stepped swatches of the ramp actually used for the overlay (lib/map/kde atlasHeat). */}
              <span style={{ display: "inline-flex", border: "1px solid #dfe7e3" }}>
                {kdeLegend.map(c => <span key={c} style={{ width: 9, height: 8, background: c, display: "inline-block" }} />)}
              </span>
              WCO density, relative (low → high)
            </span>
          )}
        </div>
        <div style={S.note}>{note}</div>
      </footer>
    </div>,
    document.body,
  );
}

const S: Record<string, React.CSSProperties> = {
  header: {
    display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16,
    paddingBottom: 8, marginBottom: 10, borderBottom: "2px solid #0f6e56",
    fontFamily: "system-ui, -apple-system, sans-serif",
  },
  title: { fontSize: 17, fontWeight: 800, color: "#0b3d30" },
  subtitle: { fontSize: 10.5, color: "#4b6b61", marginTop: 2 },
  generated: { fontSize: 9.5, color: "#6b8a80", textAlign: "right", whiteSpace: "nowrap" },
  mapBox: { width: "100%", height: "7.85in", borderRadius: 6, overflow: "hidden", border: "1px solid #dfe7e3" },
  footer: { marginTop: 10, fontFamily: "system-ui, -apple-system, sans-serif" },
  legend: { display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: 10, color: "#1f3d35" },
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 },
  note: { marginTop: 8, fontSize: 9, color: "#6b8a80", lineHeight: 1.45 },
};
