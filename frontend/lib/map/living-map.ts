/**
 * The living map (presentation only; client-only). Watches the flat-marker panes of the workspace map
 * (lib/map/flat-marker.ts) and animates how markers arrive, change and leave. It never creates, moves,
 * filters or styles a marker on its own: every layer keeps its own logic (clustering, Gi* classes,
 * selection, filters) and this module only animates the DOM those layers produce.
 *
 *   data change  (filters, week, colour-by, a new dataset; the map is not moving)
 *     · new markers settle in from the centre of the view outward (scale 0.3 → 1, fade in; the delay
 *       grows with the distance from the centre, at most 420 ms)
 *     · a marker that stays where it was but changes class, size or state re-colours and re-sizes in
 *       place (the old look cross-fades into the new one)
 *     · markers that leave shrink and fade out (a short-lived ghost copy, never interactive)
 *   navigation   (pan / zoom, for 400 ms after it ends, or a data change that re-frames the map)
 *     · only a short opacity fade-in of the markers and clusters that newly appear; nothing morphs and
 *       nothing leaves with a ghost (a zoom also clears any ghost still fading)
 *   reduced motion
 *     · opacity only, 140 ms linear: arrivals fade in, leavers fade out, a changed marker cross-fades;
 *       nothing scales or sweeps, so the change is still legible
 *
 * Budget: transform and opacity only (Web Animations API), only for markers inside the view, nothing at
 * all when a batch touches more than MAX_NODES markers, and one layout read per batch (all ghosts are
 * attached first, then every size is read, then the animations start).
 */
import L from "leaflet";
import { DISC_PANE, RING_PANE, ensurePanes } from "@/lib/map/flat-marker";

const OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const IN = "cubic-bezier(0.5, 0, 0.75, 0)";
const MAX_NODES = 400;
const SWEEP_MS = 420;
const SETTLE_AFTER_MOVE_MS = 400;
const VIEW_MARGIN = 60;
const STILL_MS = 140;

type Pos = { x: number; y: number };
type Gone = { el: HTMLElement; pane: HTMLElement; pos: Pos };
type Swap = { wrap: HTMLElement; old: HTMLElement[] };
type Pair = { from: HTMLElement; to: HTMLElement; done: () => void };

const posOf = (el: HTMLElement): Pos | null => (el as unknown as { _leaflet_pos?: Pos })._leaflet_pos ?? null;
const markOf = (el: HTMLElement) => el.querySelector<HTMLElement>(":scope > .fm-disc, :scope > .fm-ring");

function ghost(el: HTMLElement) {
  el.classList.add("lm-ghost");
  el.setAttribute("aria-hidden", "true");
  el.tabIndex = -1;
  el.removeAttribute("role");
  el.removeAttribute("title");
  return el;
}

export function enableLivingMap(map: L.Map): () => void {
  if (typeof window === "undefined" || typeof Element.prototype.animate !== "function") return () => {};
  ensurePanes(map);
  const discs = map.getPane(DISC_PANE)!;
  const rings = map.getPane(RING_PANE)!;
  const panes = [discs, rings];
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ── Is the map moving? (pan / zoom re-renders are navigation, not data changes) ───────────────
  let moving = false;
  let settleUntil = 0;
  const clearGhosts = () => panes.forEach(p => p.querySelectorAll(".lm-ghost").forEach(g => g.remove()));
  const onStart = () => { moving = true; };
  const onZoomStart = () => { moving = true; clearGhosts(); };   // a ghost would stay put while the map scales
  const onEnd = () => { moving = false; settleUntil = performance.now() + SETTLE_AFTER_MOVE_MS; };
  map.on("movestart", onStart);
  map.on("zoomstart", onZoomStart);
  map.on("moveend zoomend", onEnd);
  const navigating = () => moving || performance.now() < settleUntil
    || !!(map as unknown as { _animatingZoom?: boolean })._animatingZoom;

  // ── Collect one batch of DOM changes per frame ─────────────────────────────────────────────────
  let added = new Set<HTMLElement>();
  let gone: Gone[] = [];
  let swaps: Swap[] = [];
  let batchNav = false;
  let frame = 0;

  const mo = new MutationObserver(records => {
    if (!frame) batchNav = navigating();
    for (const r of records) {
      const t = r.target as HTMLElement;
      if (t === discs || t === rings) {
        r.addedNodes.forEach(n => {
          if (n instanceof HTMLElement && n.classList.contains("fm-wrap") && !n.classList.contains("lm-ghost")) added.add(n);
        });
        r.removedNodes.forEach(n => {
          if (!(n instanceof HTMLElement) || !n.classList.contains("fm-wrap") || n.classList.contains("lm-ghost")) return;
          if (added.delete(n)) return;              // added and removed in the same batch: never seen
          const pos = posOf(n);
          if (pos) gone.push({ el: n, pane: t, pos });
        });
      } else if (t.classList?.contains("fm-wrap") && !t.classList.contains("lm-ghost")) {
        // setIcon on a reused DivIcon element: the wrapper stays, its disc / ring is replaced (state change).
        const old = [...r.removedNodes].filter((n): n is HTMLElement =>
          n instanceof HTMLElement && (n.classList.contains("fm-disc") || n.classList.contains("fm-ring")) && !n.classList.contains("lm-ghost"));
        if (old.length) swaps.push({ wrap: t, old });
      }
    }
    if (!frame) frame = requestAnimationFrame(flush);
  });
  panes.forEach(p => mo.observe(p, { childList: true, subtree: true }));

  function flush() {
    frame = 0;
    const add = [...added].filter(el => el.isConnected);
    const leave = gone;
    const sw = swaps;
    added = new Set(); gone = []; swaps = [];
    if (add.length + leave.length > MAX_NODES) return;
    // A data change that re-frames the map (a filter followed by a fit) counts as navigation.
    const nav = batchNav || navigating();
    const still = reduce.matches;

    const size = map.getSize();
    const center = L.point(size.x / 2, size.y / 2);
    const reach = Math.hypot(size.x, size.y) / 2 || 1;
    const screen = (p: Pos) => map.layerPointToContainerPoint(L.point(p.x, p.y));
    const inView = (p: L.Point) => p.x > -VIEW_MARGIN && p.y > -VIEW_MARGIN && p.x < size.x + VIEW_MARGIN && p.y < size.y + VIEW_MARGIN;
    const keyOf = (pane: HTMLElement, p: Pos) => `${pane === discs ? "d" : "r"}:${Math.round(p.x)},${Math.round(p.y)}`;

    const previous = new Map<string, Gone>();
    leave.forEach(g => previous.set(keyOf(g.pane, g.pos), g));

    // Pass 1 (writes only): enter animations, exit ghosts, and ghosts re-attached for the cross-fades.
    const pairs: Pair[] = [];
    for (const el of add) {
      const pane = el.parentElement as HTMLElement | null;
      const pos = posOf(el);
      if (!pane || !pos) continue;
      const key = keyOf(pane, pos);
      const before = previous.get(key);
      if (before) previous.delete(key);
      const at = screen(pos);
      if (!inView(at)) continue;
      if (before) {
        if (!nav && before.el.innerHTML !== el.innerHTML) {
          const g = ghost(before.el);
          pane.appendChild(g);
          const from = markOf(g), to = markOf(el);
          if (from && to) pairs.push({ from, to, done: () => g.remove() }); else g.remove();
        }
        continue;
      }
      const mark = markOf(el);
      if (!mark) continue;
      if (still || nav) {
        mark.animate([{ opacity: 0, offset: 0 }], { duration: still ? STILL_MS : 220, easing: still ? "linear" : OUT });
      } else {
        const delay = Math.min(1, at.distanceTo(center) / reach) * SWEEP_MS;
        mark.animate([{ opacity: 0, transform: "scale(0.3)", offset: 0 }], { duration: 560, delay, easing: OUT, fill: "backwards" });
      }
    }

    // Markers that left on a data change shrink and fade out (a ghost copy, removed when done).
    if (!nav) previous.forEach(g => { if (inView(screen(g.pos))) exit(g, still); });

    if (!nav) sw.forEach(s => {
      if (!s.wrap.isConnected) return;
      s.old.forEach(old => {
        const to = [...s.wrap.children].find(c => c !== old && !c.classList.contains("lm-ghost") && c.className === old.className) as HTMLElement | undefined;
        if (!to || to.outerHTML === old.outerHTML) return;
        old.classList.add("lm-ghost");
        old.setAttribute("aria-hidden", "true");
        s.wrap.appendChild(old);
        pairs.push({ from: old, to, done: () => old.remove() });
      });
    });
    if (!pairs.length) return;

    // Pass 2 (one layout): read every old and new size. Pass 3 (writes): start the cross-fades.
    const ratios = still ? pairs.map(() => 1) : pairs.map(p => {
      const a = p.from.getBoundingClientRect().width, b = p.to.getBoundingClientRect().width;
      return a > 0 && b > 0 ? a / b : 1;
    });
    pairs.forEach((p, i) => crossfade(p, ratios[i], still));
  }

  function exit(g: Gone, still: boolean) {
    const el = ghost(g.el);
    g.pane.appendChild(el);
    const mark = markOf(el);
    if (!mark) { el.remove(); return; }
    const end = still ? { opacity: 0 } : { opacity: 0, transform: "scale(0.4)" };
    mark.animate([{}, end], { duration: still ? STILL_MS : 260, easing: still ? "linear" : IN, fill: "forwards" })
      .finished.catch(() => {}).finally(() => el.remove());
  }

  /** The old look cross-fades into the new one; the new one grows or shrinks from the old size. */
  function crossfade({ from, to, done }: Pair, r: number, still: boolean) {
    if (still) {
      to.animate([{ opacity: 0, offset: 0 }], { duration: STILL_MS, easing: "linear" });
      from.animate([{ opacity: 0, offset: 1 }], { duration: STILL_MS, easing: "linear", fill: "forwards" })
        .finished.catch(() => {}).finally(done);
      return;
    }
    to.animate([{ transform: `scale(${r.toFixed(3)})`, offset: 0 }], { duration: 420, easing: OUT });
    from.animate([{ opacity: 0, transform: `scale(${(1 / r).toFixed(3)})`, offset: 1 }], { duration: 320, easing: OUT, fill: "forwards" })
      .finished.catch(() => {}).finally(done);
  }

  return () => {
    mo.disconnect();
    if (frame) cancelAnimationFrame(frame);
    map.off("movestart", onStart);
    map.off("zoomstart", onZoomStart);
    map.off("moveend zoomend", onEnd);
    clearGhosts();
  };
}
