/**
 * Flat halo markers (Design Update 4 final) for every establishment point on the maps,
 * in both "Color by" modes. Client-only (Leaflet). Style: lib/map/flat-style.ts; sizes by zoom:
 * lib/map/markerScale.ts.
 *
 * A marker is TWO divIcons in two map panes:
 *   ring pane (z 590, below)  – a transparent circle whose halo is two zero-blur box-shadow spreads
 *   disc pane (z 600, above)  – the flat solid disc with an optional number
 * so one marker's rings never cover another marker's disc. Each icon is a fixed transparent
 * wrapper (the hit area: 24 px, 36 px on touch) with the disc centred in it, so the anchor
 * stays centred at every zoom. Icons are cached by key (colour, kind, size bucket, label,
 * state) and never recreated on zoom: ensurePanes() keeps the zoom variables on the container.
 */
import L from "leaflet";
import { DISC_PANE, RING_PANE, flatAttrs, flatVars, type FlatStyle } from "@/lib/map/flat-style";
import { HIT_AREA, applyMarkerScale } from "@/lib/map/markerScale";

export * from "@/lib/map/flat-style";

const scaled = new WeakSet<L.Map>();

/** Create the two panes once per map and keep the zoom variables on its container (idempotent). */
export function ensurePanes(map: L.Map) {
  if (!map.getPane(RING_PANE)) {
    const p = map.createPane(RING_PANE);
    p.style.zIndex = "590";
    p.style.pointerEvents = "none";
  }
  if (!map.getPane(DISC_PANE)) map.createPane(DISC_PANE).style.zIndex = "600";
  if (!scaled.has(map)) {
    scaled.add(map);
    // Keyboard focus gets the hover feedback on the ring too (both layers): the ring icon of a
    // marker sits at exactly the same position (same transform) in the ring pane.
    const discs = map.getPane(DISC_PANE)!, rings = map.getPane(RING_PANE)!;
    const ringFor = (t: EventTarget | null) => {
      const w = (t as HTMLElement | null)?.closest?.(".fm-wrap") as HTMLElement | null;
      if (!w) return null;
      // Skips the living map's fading ghost copies (lib/map/living-map.ts), which share a marker's position.
      return [...rings.querySelectorAll<HTMLElement>(".fm-wrap--ring:not(.lm-ghost)")].find(r => r.style.transform === w.style.transform)?.querySelector(".fm-ring:not(.lm-ghost)") ?? null;
    };
    discs.addEventListener("focusin", e => ringFor(e.target)?.setAttribute("data-hover", "true"));
    discs.addEventListener("focusout", e => ringFor(e.target)?.removeAttribute("data-hover"));
    const apply = () => applyMarkerScale(map.getContainer(), map.getZoom());
    map.whenReady(apply);
    map.on("zoomend", apply);
  }
}

const css = (s: FlatStyle) => Object.entries(flatVars(s)).map(([k, v]) => `${k}:${v}`).join(";");
const attrs = (s: FlatStyle) => Object.entries(flatAttrs(s)).map(([k, v]) => ` ${k}="${v}"`).join("");
const esc = (t: string) => t.replace(/[<>&"]/g, "");

export function discHtml(s: FlatStyle): string {
  return `<span class="fm-disc"${attrs(s)} style="${css(s)}">${esc(s.label ?? "")}</span>`;
}
export function ringHtml(s: FlatStyle): string {
  const pulse = s.pulse ? ' data-pulse="true"' : "";
  return `<span class="fm-ring"${attrs(s)}${pulse} style="${css(s)}"></span>`;
}

const touch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
/** Hit-area wrapper: 24 px (36 px on touch); clusters up to 30 px get at least 32 px. */
const hitBox = (s: FlatStyle) => Math.max(touch() ? HIT_AREA.touch : HIT_AREA.pointer, s.kind === "cluster" ? 32 : 0);

const keyOf = (s: FlatStyle) =>
  [s.fill, s.ink, s.kind ?? "point", s.k ?? 1, s.bucket ?? 0, s.label ?? "", s.state ?? "normal", s.rings === false ? 0 : 1, s.pulse ? 1 : 0, s.yellow ? 1 : 0].join("|");
const discCache = new Map<string, L.DivIcon>();
const ringCache = new Map<string, L.DivIcon>();

export function discIcon(s: FlatStyle): L.DivIcon {
  const k = keyOf(s);
  let i = discCache.get(k);
  if (!i) {
    const b = hitBox(s);
    i = L.divIcon({ className: "fm-wrap", html: discHtml(s), iconSize: [b, b], iconAnchor: [b / 2, b / 2], tooltipAnchor: [0, -8] });
    discCache.set(k, i);
  }
  return i;
}
export function ringIcon(s: FlatStyle): L.DivIcon {
  const k = keyOf(s);
  let i = ringCache.get(k);
  if (!i) {
    const b = hitBox(s);
    i = L.divIcon({ className: "fm-wrap fm-wrap--ring", html: ringHtml(s), iconSize: [b, b], iconAnchor: [b / 2, b / 2] });
    ringCache.set(k, i);
  }
  return i;
}

/** Hover / focus feedback on the ring of a marker pair (the ring lives in another pane, so CSS :hover cannot reach it). */
export function setRingHover(ring: L.Marker | null | undefined, on: boolean) {
  const el = ring?.getElement()?.querySelector(".fm-ring");
  if (el) { if (on) el.setAttribute("data-hover", "true"); else el.removeAttribute("data-hover"); }
}

/** Rendered radius of a marker's disc in px (card and label placement). */
export function discRadius(m: L.Marker): number {
  const d = m.getElement()?.querySelector(".fm-disc");
  return d ? d.getBoundingClientRect().width / 2 : 8;
}
