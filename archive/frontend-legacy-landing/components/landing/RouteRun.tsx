"use client";

/**
 * Landing "process" section: an illustrative collection run across Batangas City.
 * The truck drives the route stop by stop, pauses to collect, and the counters
 * add up. Plays while on screen; the visitor can pause, replay or jump to a stop.
 * Numbers are illustrative, not live data.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { LpIcon } from "./icons";
import { useInView, useReducedMotion } from "./use-in-view";

const PTS: [number, number][] = [
  [96, 262], [152, 246], [214, 228], [266, 220], [322, 200], [376, 164], [434, 132], [494, 108], [552, 76],
];
const STOP_IDX = [0, 2, 4, 6, 8];
const STOPS = [
  { name: "Depot", litres: 0 },
  { name: "Poblacion", litres: 38 },
  { name: "SM City", litres: 64 },
  { name: "Kumintang", litres: 41 },
  { name: "Alangilan", litres: 27 },
];
const LABEL_POS: [number, number, "start" | "end"][] = [[96, 290, "start"], [214, 256, "start"], [334, 222, "start"], [420, 112, "end"], [540, 58, "end"]];
const KM = 6.4;            // illustrative length of the whole run
const SPEED = 150;         // map units per second
const DWELL = 950;         // ms at each stop

const CUM: number[] = [0];
for (let i = 1; i < PTS.length; i++) CUM.push(CUM[i - 1] + Math.hypot(PTS[i][0] - PTS[i - 1][0], PTS[i][1] - PTS[i - 1][1]));
const TOTAL = CUM[CUM.length - 1];
const STOP_AT = STOP_IDX.map(i => CUM[i]);
const TOTAL_L = STOPS.reduce((a, s) => a + s.litres, 0);

function pointAt(s: number) {
  let i = 0;
  while (i < PTS.length - 2 && CUM[i + 1] < s) i++;
  const t = Math.min(1, Math.max(0, (s - CUM[i]) / (CUM[i + 1] - CUM[i])));
  const [ax, ay] = PTS[i], [bx, by] = PTS[i + 1];
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, a: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, i };
}
const pts = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

export default function RouteRun() {
  const reduce = useReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>(0.35, false);
  const [s, setS] = useState(0);
  const [served, setServed] = useState(0);
  const [playing, setPlaying] = useState(true);
  const sRef = useRef(0), servedRef = useRef(0), wait = useRef(0);

  const jump = useCallback((i: number) => {
    sRef.current = STOP_AT[i]; servedRef.current = i;
    setS(STOP_AT[i]); setServed(i);
    wait.current = performance.now() + 1400;
  }, []);

  // With reduced motion the run is shown finished; stops can still be picked.
  useEffect(() => { if (reduce) jump(STOPS.length - 1); }, [reduce, jump]);

  useEffect(() => {
    if (!playing || !inView || reduce) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last); last = now;
      if (now >= wait.current) {
        if (servedRef.current >= STOPS.length - 1) {
          sRef.current = 0; servedRef.current = 0; setS(0); setServed(0);
          wait.current = now + 900;
        } else {
          const target = STOP_AT[servedRef.current + 1];
          let ns = sRef.current + (SPEED * dt) / 1000;
          if (ns >= target) {
            ns = target;
            servedRef.current += 1; setServed(servedRef.current);
            wait.current = now + (servedRef.current === STOPS.length - 1 ? 2800 : DWELL);
          }
          sRef.current = ns; setS(ns);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, inView, reduce]);

  const truck = pointAt(s);
  const trail = [...PTS.slice(0, truck.i + 1), [truck.x, truck.y] as [number, number]];
  const litres = STOPS.slice(1, served + 1).reduce((a, st) => a + st.litres, 0);
  const done = served >= STOPS.length - 1;

  return (
    <div className="wl-run" ref={ref}>
      <div className="wl-run__map">
        <svg viewBox="0 0 640 320" role="img" aria-label={`Illustrative collection run: ${STOPS.map(x => x.name).join(", ")}`}>
          <defs>
            <radialGradient id="wl-r-hot"><stop offset="0" stopColor="#ff8a65" stopOpacity="0.5" /><stop offset="1" stopColor="#ff8a65" stopOpacity="0" /></radialGradient>
            <radialGradient id="wl-r-warm"><stop offset="0" stopColor="#f5c451" stopOpacity="0.4" /><stop offset="1" stopColor="#f5c451" stopOpacity="0" /></radialGradient>
            <radialGradient id="wl-r-cool"><stop offset="0" stopColor="#7ef0c8" stopOpacity="0.32" /><stop offset="1" stopColor="#7ef0c8" stopOpacity="0" /></radialGradient>
            <pattern id="wl-r-grid" width="26" height="26" patternUnits="userSpaceOnUse">
              <path d="M 26 0 L 0 0 0 26" fill="none" stroke="rgba(126,240,200,0.07)" strokeWidth="1" />
            </pattern>
            <linearGradient id="wl-r-sea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0b5a7a" stopOpacity="0.55" /><stop offset="1" stopColor="#083b55" stopOpacity="0.8" />
            </linearGradient>
          </defs>
          <rect width="640" height="320" fill="#0a3a2d" />
          <rect width="640" height="320" fill="url(#wl-r-grid)" />
          <path d="M 0 210 C 50 224, 92 270, 150 286 C 196 298, 222 320, 236 320 L 0 320 Z" fill="url(#wl-r-sea)" />
          <path d="M 0 210 C 50 224, 92 270, 150 286 C 196 298, 222 320, 236 320" fill="none" stroke="rgba(126,220,255,0.35)" strokeWidth="1.4" />
          <path d="M 640 222 C 566 206, 510 240, 446 236 C 390 232, 336 262, 292 296 L 282 320" fill="none" stroke="rgba(110,190,230,0.45)" strokeWidth="2.6" />
          <g fill="none" stroke="rgba(255,255,255,0.12)" strokeLinecap="round">
            <path d="M 70 170 L 214 228 L 330 196 L 630 30" strokeWidth="3.5" />
            <path d="M 214 228 L 300 80 L 330 0" strokeWidth="2.2" />
            <path d="M 322 200 L 420 320" strokeWidth="2.2" />
            <path d="M 150 84 L 434 132 L 640 150" strokeWidth="1.8" />
            <path d="M 196 160 L 206 0" strokeWidth="1.5" />
          </g>
          <circle cx="322" cy="200" r="92" fill="url(#wl-r-hot)" />
          <circle cx="214" cy="228" r="66" fill="url(#wl-r-warm)" />
          <circle cx="434" cy="132" r="66" fill="url(#wl-r-warm)" />
          <circle cx="552" cy="76" r="58" fill="url(#wl-r-cool)" />

          {/* Route: planned (dashed) and driven (solid) */}
          <polyline points={pts(PTS)} fill="none" stroke="rgba(245,196,81,0.45)" strokeWidth="2.4" strokeDasharray="6 7" strokeLinecap="round" strokeLinejoin="round" className="wl-run__plan" />
          <polyline points={pts(trail)} fill="none" stroke="#f5c451" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />

          {STOPS.map((st, i) => {
            const [x, y] = PTS[STOP_IDX[i]];
            const state = i <= served ? "done" : i === served + 1 ? "next" : "todo";
            return (
              <g key={st.name} className={`wl-rs wl-rs--${state}`}>
                {state === "next" && <circle className="wl-rs__ping" cx={x} cy={y} r="11" />}
                {i === 0
                  ? <rect x={x - 9} y={y - 9} width="18" height="18" rx="5" className="wl-rs__depot" />
                  : <circle cx={x} cy={y} r="9" className="wl-rs__dot" />}
                {i > 0 && state === "done" && <path d={`M ${x - 4} ${y} l 3 3 l 5.5 -6`} className="wl-rs__tick" />}
                <text x={LABEL_POS[i][0]} y={LABEL_POS[i][1]} textAnchor={LABEL_POS[i][2]} className="wl-rs__label">{st.name.toUpperCase()}</text>
              </g>
            );
          })}

          {served > 0 && (
            <text key={served} x={PTS[STOP_IDX[served]][0]} y={PTS[STOP_IDX[served]][1] - 20} textAnchor="middle" className="wl-run__pop">
              +{STOPS[served].litres} L
            </text>
          )}

          {/* Truck: oil tank + cab, pointing along the road */}
          <g transform={`translate(${truck.x.toFixed(1)} ${truck.y.toFixed(1)}) rotate(${truck.a.toFixed(1)})`}>
            <ellipse cx="0" cy="0" rx="22" ry="13" fill="rgba(245,196,81,0.18)" />
            <rect x="-14" y="-7" width="17" height="14" rx="7" fill="#f5c451" stroke="#06281e" strokeWidth="1.5" />
            <rect x="4" y="-6.5" width="9" height="13" rx="2.5" fill="#ffffff" stroke="#06281e" strokeWidth="1.5" />
          </g>
          <text x="16" y="306" className="wl-run__sea">BATANGAS BAY</text>
        </svg>

        <div className="wl-run__ctl">
          <button type="button" className="wl-iconbtn" onClick={() => setPlaying(p => !p)} aria-label={playing ? "Pause the run" : "Play the run"} disabled={reduce}>
            <LpIcon name={playing && !reduce ? "pause" : "play"} size={18} />
          </button>
          <button type="button" className="wl-iconbtn" onClick={() => { jump(0); setPlaying(true); }} aria-label="Replay from the depot">
            <LpIcon name="replay" size={18} />
          </button>
        </div>
      </div>

      <div className="wl-run__hud" aria-live="off">
        <div className="wl-hud"><b>{served}<small>/{STOPS.length - 1}</small></b><span>Stops</span></div>
        <div className="wl-hud"><b>{litres}<small> L</small></b><span>Collected</span></div>
        <div className="wl-hud"><b>{((s / TOTAL) * KM).toFixed(1)}<small> km</small></b><span>Driven</span></div>
        <div className="wl-hud wl-hud--tank">
          <span>Tank</span>
          <div className="wl-gauge"><i style={{ width: `${((litres / TOTAL_L) * 100).toFixed(1)}%` }} /></div>
          <span className={`wl-run__status${done ? " is-done" : ""}`}>{done ? "Run complete" : `Next: ${STOPS[served + 1].name}`}</span>
        </div>
      </div>

      <ol className="wl-run__stops">
        {STOPS.map((st, i) => (
          <li key={st.name}>
            <button type="button" onClick={() => jump(i)}
                    className={`wl-stop${i <= served ? " is-done" : ""}${i === served + 1 ? " is-next" : ""}`}
                    aria-label={`Jump to ${st.name}`}>
              {i <= served && i > 0 ? <LpIcon name="check" size={13} stroke={2.6} /> : <span className="wl-stop__n">{i === 0 ? "D" : i}</span>}
              {st.name}
            </button>
          </li>
        ))}
      </ol>
      <p className="wl-run__note">Illustrative run · stops in nearest-neighbour order along OSRM roads</p>
    </div>
  );
}
