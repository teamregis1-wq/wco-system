"use client";

/**
 * Landing hero: an illustrative isometric city block (not live data). Coloured
 * zones stand for Gi* hotspots and KDE density, arcs for collection flows, and
 * pins for what the system tracks. Layers can be switched on and off; pins cycle
 * on their own until the visitor points at the map. Mouse movement tilts it.
 *
 * Everything is computed from fixed numbers (seeded generator), so server and
 * client render identical markup.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { LpIcon } from "./icons";
import { useReducedMotion } from "./use-in-view";

// Isometric projection: one grid unit → (CX, CY) on screen; z is screen pixels upward.
const CX = 20.8, CY = 12;
const N = 16;
const HUB = { x: 9.7, y: 7.7 };          // the main crossing
const PIN_Z = 74;
const VB = { x: -345, y: -84, w: 690, h: 490 };

function iso(x: number, y: number, z = 0): [number, number] {
  return [(x - y) * CX, (x + y) * CY - z];
}
function poly(...p: [number, number, number][]) {
  return p.map(([x, y, z]) => iso(x, y, z).map(n => n.toFixed(1)).join(",")).join(" ");
}
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Layer = "hot" | "density" | "flows" | "sites";
const ZONES = [
  { id: "hot",   x: 12.8, y: 4.0,  r: 3.3, c: "#ff8a65", layer: "hot" as Layer },
  { id: "warm",  x: 4.4,  y: 11.8, r: 3.0, c: "#f5c451", layer: "hot" as Layer },
  { id: "dens",  x: 13.0, y: 12.6, r: 3.4, c: "#7ef0c8", layer: "density" as Layer },
  { id: "reach", x: 4.2,  y: 3.6,  r: 2.8, c: "#6ec3e6", layer: "flows" as Layer },
];
const PINS = [
  { zone: "hot",   icon: "flame", c: "#ff8a65", title: "Gi* hotspot",      text: "A statistically significant cluster of oil" },
  { zone: "dens",  icon: "trend", c: "#7ef0c8", title: "13-week forecast", text: "LSTM outlook for every site" },
  { zone: "warm",  icon: "food",  c: "#f5c451", title: "Restaurant",       text: "Weekly litres and oil quality logged" },
  { zone: "reach", icon: "truck", c: "#6ec3e6", title: "Collector",        text: "Nearby pick-ups ranked by volume and road distance" },
];
const LAYERS: { k: Layer; label: string; c: string }[] = [
  { k: "hot", label: "Hotspots", c: "#ff8a65" },
  { k: "density", label: "Density", c: "#7ef0c8" },
  { k: "flows", label: "Routes", c: "#f5c451" },
  { k: "sites", label: "Sites", c: "#ffffff" },
];

type Bld = { x: number; y: number; w: number; d: number; h: number; tint?: string };

function buildCity(): Bld[] {
  const r = rng(11);
  const xs = [[0.3, 8.7], [10.7, 15.7]], ys = [[0.3, 6.7], [8.7, 15.7]];
  const out: Bld[] = [];
  for (const [x0, x1] of xs) for (const [y0, y1] of ys) {
    for (let x = x0; x + 1.1 <= x1; x += 1.9) for (let y = y0; y + 1.1 <= y1; y += 1.9) {
      const roll = r();
      const w = Math.min(1.1 + r() * 0.6, x1 - x), d = Math.min(1.1 + r() * 0.6, y1 - y);
      const hr = r();
      if (roll < 0.14) continue;                                   // open lot
      // keep a small plaza under every pin
      if (ZONES.some(z => Math.abs(x + w / 2 - z.x) < 1.25 && Math.abs(y + d / 2 - z.y) < 1.25)) continue;
      const cx = x + w / 2, cy = y + d / 2;
      const near = Math.max(0, 6.5 - Math.hypot(cx - HUB.x, cy - HUB.y));
      const zone = ZONES.find(z => Math.hypot(cx - z.x, cy - z.y) < z.r * 0.85);
      out.push({ x, y, w, d, h: Math.round(16 + hr * 38 + near * near * 3), tint: zone?.c });
    }
  }
  return out.sort((a, b) => (a.x + a.w / 2 + a.y + a.d / 2) - (b.x + b.w / 2 + b.y + b.d / 2));
}

function arc(to: { x: number; y: number }) {
  const [x1, y1] = iso(HUB.x, HUB.y, 6);
  const [x2, y2] = iso(to.x, to.y, 22);
  const [mx, my] = iso((HUB.x + to.x) / 2, (HUB.y + to.y) / 2, 150);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
const line = (a: [number, number, number], b: [number, number, number]) => {
  const [x1, y1] = iso(...a), [x2, y2] = iso(...b);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

export default function HeroCity() {
  const reduce = useReducedMotion();
  const city = useMemo(buildCity, []);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ hot: true, density: true, flows: true, sites: true });
  const [active, setActive] = useState(0);
  const [hold, setHold] = useState(false);
  const stage = useRef<HTMLDivElement>(null);

  // Pins take turns showing their label until the visitor takes over.
  useEffect(() => {
    if (hold || reduce || !layers.sites) return;
    const t = window.setInterval(() => setActive(a => (a + 1) % PINS.length), 2800);
    return () => window.clearInterval(t);
  }, [hold, reduce, layers.sites]);

  function tilt(e: React.PointerEvent<HTMLDivElement>) {
    if (reduce || e.pointerType !== "mouse" || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    stage.current.style.setProperty("--tx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    stage.current.style.setProperty("--ty", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  }
  function untilt() {
    stage.current?.style.setProperty("--tx", "0");
    stage.current?.style.setProperty("--ty", "0");
    setHold(false);
  }
  const off = (k: Layer) => (layers[k] ? "wl-layer" : "wl-layer wl-off");
  const activeZone = PINS[active].zone;
  const zone = (id: string) => ZONES.find(z => z.id === id)!;

  return (
    <div className="wl-city">
      <div className="wl-city__stage" ref={stage} onPointerMove={tilt} onPointerEnter={() => setHold(true)} onPointerLeave={untilt}>
        <svg className="wl-city__svg" viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} role="img"
             aria-label="Illustrative 3D city: oil hotspots, density, collection routes and tracked sites">
          <defs>
            {ZONES.map(z => (
              <radialGradient key={z.id} id={`wl-z-${z.id}`}>
                <stop offset="0" stopColor={z.c} stopOpacity="0.75" />
                <stop offset="0.7" stopColor={z.c} stopOpacity="0.3" />
                <stop offset="1" stopColor={z.c} stopOpacity="0" />
              </radialGradient>
            ))}
            <marker id="wl-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 1 1 L 9 5 L 1 9 z" fill="#f5c451" />
            </marker>
          </defs>

          {/* Slab edges give the block its thickness. */}
          <polygon points={poly([0, N, 0], [N, N, 0], [N, N, -14], [0, N, -14])} fill="#062219" />
          <polygon points={poly([N, 0, 0], [N, N, 0], [N, N, -14], [N, 0, -14])} fill="#041a13" />

          {/* Ground-level art drawn in grid units through the isometric matrix. */}
          <g transform={`matrix(${CX} ${CY} ${-CX} ${CY} 0 0)`}>
            <rect width={N} height={N} fill="#0c3a2e" />
            <path d={Array.from({ length: N - 1 }, (_, i) => `M ${i + 1} 0 V ${N} M 0 ${i + 1} H ${N}`).join(" ")}
                  stroke="rgba(126,240,200,0.07)" strokeWidth="0.03" />
            {ZONES.map(z => (
              <g key={z.id} className={`${off(z.layer)}${z.id === activeZone ? " is-on" : ""}`}>
                <circle cx={z.x} cy={z.y} r={z.r} fill={`url(#wl-z-${z.id})`} />
                <circle className="wl-halo" cx={z.x} cy={z.y} r={z.r} fill="none" stroke={z.c} strokeWidth="0.05" />
                <circle cx={z.x} cy={z.y} r={z.r} fill="none" stroke={z.c} strokeOpacity="0.35" strokeWidth="0.035" strokeDasharray="0.25 0.18" />
              </g>
            ))}
            {/* Roads, lane markings and zebra crossings */}
            <rect x="0" y="7" width={N} height="1.4" fill="#082a21" />
            <rect x="9" y="0" width="1.4" height={N} fill="#082a21" />
            <path d="M 0 7.7 H 9 M 10.4 7.7 H 16 M 9.7 0 V 7 M 9.7 8.4 V 16" stroke="rgba(245,196,81,0.55)" strokeWidth="0.06" strokeDasharray="0.35 0.3" />
            <g fill="rgba(255,255,255,0.32)">
              {[0, 1, 2, 3, 4].map(i => (
                <g key={i}>
                  <rect x="8.3" y={7.1 + i * 0.26} width="0.55" height="0.12" />
                  <rect x="10.55" y={7.1 + i * 0.26} width="0.55" height="0.12" />
                  <rect x={9.1 + i * 0.26} y="6.3" width="0.12" height="0.55" />
                  <rect x={9.1 + i * 0.26} y="8.55" width="0.12" height="0.55" />
                </g>
              ))}
            </g>
          </g>

          {/* Buildings, back to front */}
          {city.map((b, i) => {
            const { x, y, w, d, h } = b;
            const floors: string[] = [];
            if (h > 40) for (let z = 10; z < h - 6; z += 9) {
              floors.push(line([x + w, y + 0.18, z], [x + w, y + d - 0.18, z]), line([x + 0.18, y + d, z], [x + w - 0.18, y + d, z]));
            }
            return (
              <g key={i} className="wl-bld" style={{ animationDelay: `${Math.round((x + y) * 26)}ms` }}>
                <polygon className="wl-bld__l" points={poly([x, y + d, 0], [x + w, y + d, 0], [x + w, y + d, h], [x, y + d, h])} />
                <polygon className="wl-bld__r" points={poly([x + w, y, 0], [x + w, y + d, 0], [x + w, y + d, h], [x + w, y, h])} />
                {floors.length > 0 && <path className="wl-bld__f" d={floors.join(" ")} />}
                <polygon className="wl-bld__t" points={poly([x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h])} />
                {b.tint && <polygon points={poly([x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h])} fill={b.tint} opacity="0.55" />}
              </g>
            );
          })}

          {/* Collection flows from the main crossing, and two vehicles on the roads */}
          <g className={off("flows")}>
            {PINS.map(p => {
              const z = zone(p.zone);
              return (
                <path key={p.zone} d={arc(z)} fill="none" markerEnd="url(#wl-arrow)" markerStart="url(#wl-arrow)"
                      className={`wl-flow${p.zone === activeZone ? " is-on" : ""}`} />
              );
            })}
            {[{ d: line([0.6, 7.7, 0], [15.4, 7.7, 0]), dur: "11s" }, { d: line([9.7, 0.6, 0], [9.7, 15.4, 0]), dur: "14s" }].map((v, i) => (
              <g key={i}>
                <path d={v.d} fill="none" stroke="none" />
                <circle r="5" className="wl-car" cx={reduce ? iso(HUB.x, HUB.y)[0] : 0} cy={reduce ? iso(HUB.x, HUB.y)[1] : 0}>
                  {!reduce && <animateMotion dur={v.dur} repeatCount="indefinite" path={v.d} keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear" />}
                </circle>
              </g>
            ))}
          </g>

          {/* Pin stems */}
          <g className={off("sites")}>
            {PINS.map(p => {
              const z = zone(p.zone);
              return (
                <g key={p.zone}>
                  <ellipse cx={iso(z.x, z.y)[0]} cy={iso(z.x, z.y)[1]} rx="7" ry="4" fill={p.c} opacity="0.85" />
                  <path d={line([z.x, z.y, 0], [z.x, z.y, PIN_Z - 18])} stroke={p.c} strokeWidth="2" strokeLinecap="round" />
                </g>
              );
            })}
          </g>
        </svg>

        <div className={`wl-city__pins ${layers.sites ? "" : "wl-off"}`}>
          {PINS.map((p, i) => {
            const z = zone(p.zone);
            const [px, py] = iso(z.x, z.y, PIN_Z);
            const left = ((px - VB.x) / VB.w) * 100;
            const side = left > 62 ? " wl-pin--r" : left < 38 ? " wl-pin--l" : "";
            return (
              <button key={p.zone} type="button" className={`wl-pin${side}${i === active ? " is-on" : ""}`}
                      style={{ left: `${left.toFixed(2)}%`, top: `${(((py - VB.y) / VB.h) * 100).toFixed(2)}%`,
                               ["--c" as string]: p.c, ["--d" as string]: `${i * 0.4}s` } as React.CSSProperties}
                      aria-pressed={i === active} aria-label={`${p.title}: ${p.text}`}
                      onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}>
                <span className="wl-pin__dot"><LpIcon name={p.icon} size={19} /></span>
                <span className="wl-pin__tip" aria-hidden="true"><b>{p.title}</b>{p.text}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="wl-chips" role="group" aria-label="Map layers">
        {LAYERS.map(l => (
          <button key={l.k} type="button" className="wl-chip" aria-pressed={layers[l.k]}
                  style={{ ["--c" as string]: l.c } as React.CSSProperties}
                  onClick={() => setLayers(s => ({ ...s, [l.k]: !s[l.k] }))}>
            <i />{l.label}
          </button>
        ))}
      </div>
    </div>
  );
}
