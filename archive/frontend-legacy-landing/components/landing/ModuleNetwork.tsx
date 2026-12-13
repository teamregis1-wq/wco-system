"use client";

/**
 * Landing "system" section: the six modules as a connected network around one
 * shared map, with data moving along the links. The spotlight moves from module
 * to module on its own; pointing at or tapping a module takes over.
 */
import { useEffect, useState } from "react";
import { LpIcon } from "./icons";
import { useInView, useReducedMotion } from "./use-in-view";

type Key = "hub" | "registry" | "forecast" | "hotspots" | "routes" | "dashboard" | "access";

const NODES: Record<Key, { x: number; y: number; icon: string; short: string; title: string; text: string }> = {
  hub:       { x: 300, y: 228, icon: "map",      short: "One map",   title: "One shared map",         text: "Every module reads and draws on the same map of Batangas City." },
  registry:  { x: 92,  y: 228, icon: "building", short: "Registry",  title: "Establishment Registry", text: "Geocoded sites, weekly WCO records, oil quality tests." },
  forecast:  { x: 300, y: 70,  icon: "trend",    short: "Forecast",  title: "LSTM Forecasting",       text: "Each site and the city total, 13 weeks ahead." },
  hotspots:  { x: 300, y: 372, icon: "pin",      short: "Hotspots",  title: "Hotspot Mapping",        text: "Getis-Ord Gi* and volume-weighted KDE show where oil clusters." },
  routes:    { x: 508, y: 334, icon: "route",    short: "Routes",    title: "Route Planning",         text: "Collector Finder ranks pick-ups by volume and road distance; OSRM roads, live navigation." },
  dashboard: { x: 508, y: 122, icon: "chart",    short: "Dashboard", title: "Analytics Dashboard",    text: "City totals, weekly trends, barangays, forecast vs recorded." },
  access:    { x: 112, y: 394, icon: "shield",   short: "Access",    title: "Role-Based Access",      text: "Admin, researcher, collector and viewer roles guard every module." },
};
const ORDER: Key[] = ["hub", "registry", "forecast", "hotspots", "routes", "dashboard", "access"];

// [from, to, label, bend]
const EDGES: [Key, Key, string, number][] = [
  ["registry", "forecast", "weekly records", -46],
  ["registry", "hotspots", "volumes", 46],
  ["registry", "routes", "pick-up sites", 70],
  ["forecast", "dashboard", "forecast vs recorded", -34],
  ["hotspots", "dashboard", "hotspot counts", 40],
];

function edge(a: { x: number; y: number }, b: { x: number; y: number }, bend: number) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const cx = mx + (-dy / len) * bend, cy = my + (dx / len) * bend;
  const trim = (p: { x: number; y: number }, r: number) => {
    const vx = cx - p.x, vy = cy - p.y, l = Math.hypot(vx, vy);
    return { x: p.x + (vx / l) * r, y: p.y + (vy / l) * r };
  };
  const s = trim(a, 38), e = trim(b, 42);
  const f = (n: number) => n.toFixed(1);
  return {
    d: `M ${f(s.x)} ${f(s.y)} Q ${f(cx)} ${f(cy)} ${f(e.x)} ${f(e.y)}`,
    lx: 0.25 * s.x + 0.5 * cx + 0.25 * e.x, ly: 0.25 * s.y + 0.5 * cy + 0.25 * e.y,
  };
}
const PATHS = EDGES.map(([a, b, , bend]) => edge(NODES[a], NODES[b], bend));

export default function ModuleNetwork() {
  const reduce = useReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.3);
  const [active, setActive] = useState<Key>("hub");
  const [hold, setHold] = useState(false);

  useEffect(() => {
    if (!inView || hold || reduce) return;
    const t = window.setInterval(() => setActive(a => ORDER[(ORDER.indexOf(a) + 1) % ORDER.length]), 3200);
    return () => window.clearInterval(t);
  }, [inView, hold, reduce]);

  const linked = (k: Key) => active === "hub" || active === "access" || k === active ||
    EDGES.some(([a, b]) => (a === active && b === k) || (b === active && a === k));
  const edgeOn = (i: number) => active === "access" || active === "hub" || EDGES[i][0] === active || EDGES[i][1] === active;
  const feeds = EDGES.filter(([a]) => a === active).map(([, b, l]) => ({ k: b, l }));
  const fedBy = EDGES.filter(([, b]) => b === active).map(([a, , l]) => ({ k: a, l }));
  const n = NODES[active];

  return (
    <div className={`wl-net${inView ? " wl-in" : ""}`} ref={ref}>
      <div className="wl-net__map" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)}>
        <svg viewBox="0 0 600 480" aria-hidden="true">
          <defs>
            <marker id="wl-net-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 1 1 L 9 5 L 1 9 z" fill="#7ef0c8" />
            </marker>
          </defs>
          <ellipse cx="300" cy="236" rx="286" ry="210" className={`wl-net__ring${active === "access" ? " is-on" : ""}`} />
          {ORDER.slice(1, 6).map(k => (
            <line key={k} x1={300} y1={228} x2={NODES[k].x} y2={NODES[k].y} className={`wl-net__spoke${linked(k) ? "" : " is-dim"}`} />
          ))}
          {PATHS.map((p, i) => (
            <g key={i} className={edgeOn(i) ? "is-on" : "is-dim"}>
              <path d={p.d} className="wl-net__edge" markerEnd="url(#wl-net-arrow)" />
              {!reduce && [0, 1].map(j => (
                <circle key={j} r="3.6" className="wl-net__pt">
                  <animateMotion dur="2.6s" begin={`${j * 1.3 + i * 0.2}s`} repeatCount="indefinite" path={p.d} />
                </circle>
              ))}
              {edgeOn(i) && active !== "hub" && active !== "access" && (
                <text x={p.lx} y={p.ly - 8} textAnchor="middle" className="wl-net__lbl">{EDGES[i][2]}</text>
              )}
            </g>
          ))}
        </svg>

        {ORDER.map(k => {
          const node = NODES[k];
          return (
            <button key={k} type="button"
                    className={`wl-node${k === "hub" ? " wl-node--hub" : ""}${k === active ? " is-on" : ""}${linked(k) ? "" : " is-dim"}`}
                    style={{ left: `${((node.x / 600) * 100).toFixed(2)}%`, top: `${((node.y / 480) * 100).toFixed(2)}%`,
                             ["--i" as string]: ORDER.indexOf(k) } as React.CSSProperties}
                    aria-pressed={k === active}
                    onPointerEnter={() => setActive(k)} onFocus={() => setActive(k)} onClick={() => { setActive(k); setHold(true); }}>
              <span className="wl-node__ic"><LpIcon name={node.icon} size={k === "hub" ? 30 : 24} /></span>
              <span className="wl-node__lb">{node.short}</span>
            </button>
          );
        })}
      </div>

      <div className="wl-net__info" aria-live="polite">
        <div key={active} className="wl-net__card">
          <span className="wl-net__ic"><LpIcon name={n.icon} size={26} /></span>
          <h3>{n.title}</h3>
          <p>{n.text}</p>
          {(fedBy.length > 0 || feeds.length > 0) && (
            <div className="wl-net__rel">
              {fedBy.map(r => (
                <button key={`in-${r.k}`} type="button" onClick={() => { setActive(r.k); setHold(true); }}>
                  <span>←</span>{NODES[r.k].short}<em>{r.l}</em>
                </button>
              ))}
              {feeds.map(r => (
                <button key={`out-${r.k}`} type="button" onClick={() => { setActive(r.k); setHold(true); }}>
                  <span>→</span>{NODES[r.k].short}<em>{r.l}</em>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="wl-net__dots" role="group" aria-label="Modules">
          {ORDER.map(k => (
            <button key={k} type="button" aria-label={NODES[k].title} aria-pressed={k === active}
                    className={k === active ? "is-on" : ""} onClick={() => { setActive(k); setHold(true); }} />
          ))}
        </div>
      </div>
    </div>
  );
}
