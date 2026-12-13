"use client";

import { BasemapTiles } from "@/components/map/BasemapTiles";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MapContainer, Marker, useMapEvents, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

// Fix default marker icons broken by webpack
// @ts-expect-error – private field
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl:       "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl:     "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

// Batangas City center
const DEFAULT_CENTER: [number, number] = [13.7565, 121.0583];

import { searchPlaces } from "@/lib/map/geocode";
import { Maximize2, X } from "lucide-react";
import { color as C, palette as P } from "@/lib/ui/tokens";

/** How the pin was moved: a map click, dragging the marker, or a search result. */
export type PickSource = "click" | "drag" | "search";

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

/** Center the map on the pin, except when the pin moved by the user's own hand
 *  (click/drag) and `recenterOnPick` is off — re-centering under the finger is jarring. */
function FlyTo({ lat, lng, skip }: { lat: number; lng: number; skip: React.MutableRefObject<string | null> }) {
  const map = useMap();
  useEffect(() => {
    if (skip.current === `${lat},${lng}`) return;
    map.setView([lat, lng], map.getZoom());
  }, [lat, lng, map, skip]);
  return null;
}

/** Re-measure the map after the container is resized (expand/collapse). */
function ResizeFix({ expanded }: { expanded: boolean }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 180);
    if (expanded) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    return () => clearTimeout(t);
  }, [expanded, map]);
  return null;
}

interface SearchResult {
  display_name: string;
  lat: string;
  lon: string;
}

interface Props {
  lat: number | null;
  lng: number | null;
  onChange: (lat: number, lng: number, source: PickSource) => void;
  /** Map height when not expanded (px or any CSS length). Default 220. */
  height?: number | string;
  /** Initial zoom. Default 15. */
  zoom?: number;
  /** Let the user drag the pin. Default false. */
  draggable?: boolean;
  /** Re-center the map when the pin is moved by a click or drag. Default true. */
  recenterOnPick?: boolean;
  /** Text shown under the map before a pin is placed. */
  placeholder?: string;
  /** Extra map layers (markers, circles, routes) rendered inside the map. */
  children?: ReactNode;
}

export default function LocationPicker({
  lat, lng, onChange, height = 220, zoom = 15, draggable = false, recenterOnPick = true,
  placeholder = "Click the map to place a pin, or search above", children,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  // Position of the last click/drag, so FlyTo can leave the view alone for it.
  const localPick = useRef<string | null>(null);

  const center: [number, number] = lat != null && lng != null ? [lat, lng] : DEFAULT_CENTER;

  function pick(la: number, ln: number, source: PickSource) {
    localPick.current = recenterOnPick || source === "search" ? null : `${la},${ln}`;
    onChange(la, ln, source);
  }

  // Close the expanded view with Escape
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  async function runSearch() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchMsg(null);
    setResults([]);
    try {
      const data: SearchResult[] = await searchPlaces(q);
      if (!data.length) setSearchMsg("No results — try a barangay, street, or landmark name.");
      setResults(data);
    } catch {
      setSearchMsg("Search failed — check your internet connection.");
    } finally {
      setSearching(false);
    }
  }

  function pickResult(r: SearchResult) {
    pick(parseFloat(r.lat), parseFloat(r.lon), "search");
    setResults([]);
    setQuery(r.display_name.split(",")[0]);
  }

  const wrapperStyle: React.CSSProperties = expanded
    ? {
        position: "fixed", inset: 20, zIndex: 12000,
        background: "white", borderRadius: 10, padding: 14,
        boxShadow: "0 6px 24px rgba(18,61,50,0.25)",
        display: "flex", flexDirection: "column",
      }
    : {};

  return (
    <>
      {expanded && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 11999, background: "rgba(15,23,42,0.45)" }}
          onClick={() => setExpanded(false)}
        />
      )}

      <div style={wrapperStyle}>
        {/* Search row */}
        <div style={{ position: "relative", marginBottom: 8 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } }}
              placeholder="Search a place, street, or barangay…"
              aria-label="Search a place"
              style={{
                flex: "1 1 160px", minWidth: 0, fontSize: 12, padding: "7px 10px", borderRadius: 8,
                border: `1.5px solid ${C.line}`, outline: "none", fontFamily: "inherit",
              }}
            />
            <button
              type="button"
              onClick={runSearch}
              disabled={searching}
              style={{
                fontSize: 12, padding: "7px 12px", borderRadius: 8, border: "none",
                background: searching ? C.inkSoft : C.emerald, color: "white",
                cursor: searching ? "wait" : "pointer", fontWeight: 600, whiteSpace: "nowrap",
              }}
            >
              {searching ? "…" : "Search"}
            </button>
            <button
              type="button"
              onClick={() => setExpanded(v => !v)}
              title={expanded ? "Collapse map" : "Expand map"}
              style={{
                fontSize: 12, padding: "7px 12px", borderRadius: 8,
                border: `1.5px solid ${C.line}`, background: "white", color: C.ink,
                cursor: "pointer", fontWeight: 600, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 4,
              }}
            >
              {expanded ? <><X size={14} aria-hidden /> Close</> : <><Maximize2 size={14} aria-hidden /> Expand</>}
            </button>
          </div>

          {/* Results dropdown */}
          {(results.length > 0 || searchMsg) && (
            <div style={{
              position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4,
              background: "white", border: `1px solid ${C.line}`, borderRadius: 10,
              boxShadow: "0 8px 24px rgba(0,0,0,0.14)", zIndex: 1200, overflow: "hidden",
            }}>
              {searchMsg && (
                <div style={{ padding: "9px 12px", fontSize: 12, color: C.inkSoft }}>{searchMsg}</div>
              )}
              {results.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => pickResult(r)}
                  style={{
                    display: "block", width: "100%", textAlign: "left",
                    padding: "9px 12px", fontSize: 12, color: C.ink,
                    background: "white", border: "none", cursor: "pointer",
                    borderBottom: i < results.length - 1 ? `1px solid ${C.bg}` : "none",
                    fontFamily: "inherit",
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = P.grove[50])}
                  onMouseLeave={e => (e.currentTarget.style.background = "white")}
                >
                  {r.display_name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Map — sized by this wrapper; MapContainer props are immutable
            after mount, so its own style must stay a constant 100%. */}
        <div style={{
          flex: expanded ? 1 : undefined,
          height: expanded ? "auto" : height,
          minHeight: expanded ? 0 : height,
          borderRadius: 10, overflow: "hidden", border: `1.5px solid ${C.line}`,
        }}>
          <MapContainer
            center={center}
            zoom={zoom}
            style={{ height: "100%", width: "100%", cursor: "crosshair" }}
            scrollWheelZoom={false}
          >
            <BasemapTiles
            />
            <ClickHandler onPick={(la, ln) => pick(la, ln, "click")} />
            <ResizeFix expanded={expanded} />
            {children}
            {lat != null && lng != null && (
              <>
                <Marker
                  position={[lat, lng]}
                  draggable={draggable}
                  eventHandlers={draggable ? {
                    dragend: e => {
                      const p = (e.target as L.Marker).getLatLng();
                      pick(p.lat, p.lng, "drag");
                    },
                  } : undefined}
                />
                <FlyTo lat={lat} lng={lng} skip={localPick} />
              </>
            )}
          </MapContainer>
        </div>

        <div style={{ marginTop: 5, fontSize: 12, color: C.inkSoft }}>
          {lat != null && lng != null
            ? <span style={{ fontFamily: "monospace" }}>{lat.toFixed(6)}, {lng.toFixed(6)}</span>
            : <span style={{ color: C.inkSoft }}>{placeholder}</span>
          }
          {expanded && <span style={{ marginLeft: 10, color: C.inkSoft }}>Press Esc or Close to return</span>}
        </div>
      </div>
    </>
  );
}
