"use client";

/**
 * System capabilities: a vertical tab list and one stage. Each capability's stage is a working miniature built
 * from the public registry of 368 OpenStreetMap establishments (record anatomy, establishment density with a live bandwidth, the recursive forecast
 * loop, a nearest-neighbour tour) or, for biodiesel, the molecule with the thesis's CHEMCAD results by
 * establishment type (lib/forecast/biodiesel-reference.ts, the same values the Forecasting estimator uses). Every stage
 * states what it is and how the workspace does it for real.
 */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ClipboardList, FlaskConical, MapPinned, Route, TrendingUp, type LucideIcon } from "lucide-react";
import { BARANGAY_COUNTS, BLOCK_KM, SITE_BOUNDS, SITE_LIST, densityGrid, nearestNeighbourTour } from "./geo";
import { NOT_STATED, SITES, SITE_TOTAL, TYPES, TYPE_LABEL } from "@/lib/landing-catalog";
import { TYPE_TO_CATEGORY, categoryReference, type Range } from "@/lib/forecast/biodiesel-reference";
import { TYPE_COLOR } from "./palette";
import PlateMap2D, { S } from "./PlateMap2D";
import Stage from "./Stage";
import { Prov } from "./Prov";
import { MOLECULE_FACTS, SKELETON, type Part } from "./molecule-facts";

const Molecule = dynamic(() => import("./Molecule"), { ssr: false });
const ALL = [true, true, true];

interface Cap { id: string; title: string; line: string; icon: LucideIcon }
const CAPS: Cap[] = [
  { id: "profiling", title: "Establishment profiling", line: "One registry of every WCO source", icon: ClipboardList },
  { id: "geo", title: "Geospatial intelligence", line: "Where generation clusters and concentrates", icon: MapPinned },
  { id: "lstm", title: "LSTM forecasting", line: "13 weeks ahead, per establishment", icon: TrendingUp },
  { id: "routes", title: "Route optimization", line: "Ordered pick-ups on real roads", icon: Route },
  { id: "bio", title: "Biodiesel production modeling", line: "CHEMCAD simulation of lab samples", icon: FlaskConical },
];

export default function Capabilities({ reduce, moduleLink }: { reduce: boolean; moduleLink: (href: string, label: string) => ReactNode }) {
  const [cur, setCur] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(e: KeyboardEvent) {
    const n = CAPS.length;
    const next = e.key === "ArrowDown" || e.key === "ArrowRight" ? (cur + 1) % n
      : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (cur + n - 1) % n
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setCur(next);
    tabs.current[next]?.focus();
  }
  const c = CAPS[cur];
  return (
    <div className="al-caps">
      <div className="al-caps__list" role="tablist" aria-orientation="vertical" aria-label="Capabilities" onKeyDown={onKey}>
        {CAPS.map((k, i) => {
          const Icon = k.icon;
          return (
            <button
              key={k.id} ref={el => { tabs.current[i] = el; }} type="button" role="tab" id={`cap-tab-${k.id}`}
              aria-selected={i === cur} aria-controls={`cap-panel-${k.id}`} tabIndex={i === cur ? 0 : -1}
              className="al-caps__tab" onClick={() => setCur(i)}
            >
              <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
              <span><b>{k.title}</b><small>{k.line}</small></span>
            </button>
          );
        })}
      </div>
      <div className="al-caps__stage al-glass" role="tabpanel" id={`cap-panel-${c.id}`} aria-labelledby={`cap-tab-${c.id}`} key={c.id}>
        {c.id === "profiling" && <ProfileView moduleLink={moduleLink} />}
        {c.id === "geo" && <DensityView moduleLink={moduleLink} />}
        {c.id === "lstm" && <LstmView reduce={reduce} moduleLink={moduleLink} />}
        {c.id === "routes" && <RouteView reduce={reduce} moduleLink={moduleLink} />}
        {c.id === "bio" && <BioView reduce={reduce} moduleLink={moduleLink} />}
      </div>
    </div>
  );
}

type ML = { moduleLink: (href: string, label: string) => ReactNode };

function Head({ title, tag, children }: { title: string; tag: Parameters<typeof Prov>[0]["tag"]; children: ReactNode }) {
  return (
    <div className="al-cap__head">
      <div className="al-cap__title"><h3>{title}</h3><Prov tag={tag} /></div>
      <p>{children}</p>
    </div>
  );
}

/* ── Profiling: one real catalog row (no name or code), and what each field is for ── */
const PUBLIC_FIELDS: [string, string][] = [
  ["type", "Class colour and grouping in every chart"],
  ["barangay", "Barangay charts and filters"],
  ["latitude · longitude", "The map, Gi*, density and routing"],
];
const PRIVATE_FIELDS: [string, string][] = [
  ["name · wco_code · address", "Finding it on the ground"],
  ["business_hours · seating_capacity", "When to call, and the size of the operation"],
  ["contact_info · consent_given", "Who to ask, and whether they agreed to take part"],
  ["data_source", "Synthetic or observed, shown wherever its numbers are"],
];
function ProfileView({ moduleLink }: ML) {
  const [i, setI] = useState(0);
  const s = SITE_LIST[(i * 37) % SITE_LIST.length];
  const [lat, lng] = SITES[s.i];
  return (
    <>
      <Head title="Establishment profiling" tag="CATALOG">
        Every module reads the same registry. A profile holds what is needed to find a source, group it and
        collect from it, and says where its numbers come from. Below is one of the {SITE_TOTAL} registry rows as the
        public page may show it: no name, no code, no volumes.
      </Head>
      <div className="al-record">
        <div className="al-record__card" aria-live="polite">
          <dl>
            <div><dt>type</dt><dd><i style={{ background: TYPE_COLOR[s.t] }} aria-hidden="true" />{TYPE_LABEL[s.type]}</dd></div>
            <div><dt>barangay</dt><dd>{s.barangay === NOT_STATED ? "Not stated in the address" : s.barangay}</dd></div>
            <div><dt>latitude</dt><dd className="al-num">{lat.toFixed(4)}</dd></div>
            <div><dt>longitude</dt><dd className="al-num">{lng.toFixed(4)}</dd></div>
            <div><dt>location</dt><dd>OpenStreetMap point, not field-surveyed</dd></div>
          </dl>
          <button type="button" className="al-btn al-btn--quiet" onClick={() => setI(v => v + 1)}>Show another establishment</button>
        </div>
        <div className="al-record__uses">
          <ul>
            {PUBLIC_FIELDS.map(([k, use]) => <li key={k}><code>{k}</code><span>{use}</span></li>)}
          </ul>
          <p className="al-record__held">Held in the workspace, behind sign-in</p>
          <ul>
            {PRIVATE_FIELDS.map(([k, use]) => <li key={k}><code>{k}</code><span>{use}</span></li>)}
          </ul>
        </div>
      </div>
      <div className="al-cap__foot">{moduleLink("/establishments", "Open Establishments")}</div>
    </>
  );
}
/* ── Geospatial: kernel density of establishment locations, live bandwidth ── */
const GW = 70, GH = Math.round(GW * (SITE_BOUNDS.v1 - SITE_BOUNDS.v0) / (SITE_BOUNDS.u1 - SITE_BOUNDS.u0));
function DensityView({ moduleLink }: ML) {
  const [bw, setBw] = useState(250);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = canvas.current;
      const ctx = el?.getContext("2d");
      if (!el || !ctx) return;
      // bandwidth in metres → unit space (1 unit = the imagery block's width on the ground)
      const { grid, max } = densityGrid(GW, GH, bw / (BLOCK_KM * 1000), ALL);
      const img = ctx.createImageData(GW, GH);
      for (let i = 0; i < grid.length; i++) {
        const x = Math.pow(grid[i] / max, 0.7);
        // forest → emerald → lime
        const r = x < 0.6 ? 18 + (47 - 18) * (x / 0.6) : 47 + (197 - 47) * ((x - 0.6) / 0.4);
        const g = x < 0.6 ? 61 + (191 - 61) * (x / 0.6) : 191 + (242 - 191) * ((x - 0.6) / 0.4);
        const b = x < 0.6 ? 50 + (122 - 50) * (x / 0.6) : 122 + (74 - 122) * ((x - 0.6) / 0.4);
        img.data.set([r, g, b, Math.round(Math.min(1, x * 1.6) * 205)], i * 4);
      }
      ctx.putImageData(img, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [bw]);
  return (
    <>
      <Head title="Geospatial intelligence" tag="CATALOG">
        In the workspace, Getis-Ord Gi* with FDR correction tests where weekly generation clusters, and KDE shows
        where it concentrates. Here, the same kernel runs on the registry&apos;s locations, so it shows where
        establishments are dense, not where oil is. Move the bandwidth to see how smoothing changes the picture.
      </Head>
      <div className="al-geo">
        <div className="al-geo__map">
          <PlateMap2D on={ALL} title={`Establishment density of the ${SITE_TOTAL} registry locations`} />
          <canvas ref={canvas} width={GW} height={GH} className="al-geo__kde" aria-hidden="true" />
        </div>
        <div className="al-geo__ctl">
          <label htmlFor="al-bw">Bandwidth</label>
          <output htmlFor="al-bw" className="al-num">{bw} m</output>
          <input id="al-bw" type="range" min={100} max={600} step={25} value={bw} onChange={e => setBw(Number(e.target.value))} />
          <p>A narrow kernel picks out single streets; a wide one merges neighbouring barangays into one mass. The
            workspace chooses Gi*&apos;s distance band with a sensitivity analysis.</p>
          {moduleLink("/explorer", "Open GIS Explorer")}
        </div>
      </div>
    </>
  );
}

/* ── LSTM: the recursive loop, step by step ─────────────────────────────────── */
const SEQ = 12, H = 13;
function LstmView({ reduce, moduleLink }: ML & { reduce: boolean }) {
  const [k, setK] = useState(0);
  const [playing, setPlaying] = useState(!reduce);
  useEffect(() => { if (reduce) setPlaying(false); }, [reduce]);
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setK(v => (v >= H ? 0 : v + 1)), k >= H ? 2200 : 700);
    return () => window.clearInterval(id);
  }, [playing, k]);
  return (
    <>
      <Head title="LSTM forecasting" tag="FORECAST">
        The model reads an establishment&apos;s last 12 weeks and predicts the next one. That prediction joins the
        window and the model runs again, 13 times. Each step builds on the one before, so uncertainty grows with
        the horizon. Values stay behind sign-in; this is the mechanism only.
      </Head>
      <div className="al-lstm" aria-live="polite">
        <div className="al-lstm__track" aria-hidden="true">
          {Array.from({ length: SEQ + H }, (_, i) => {
            const fc = i >= SEQ, filled = !fc || i < SEQ + k;
            const inWin = i >= k && i < k + SEQ;
            const next = i === SEQ + k && k < H;
            return <i key={i} className={`${fc ? "is-fc" : ""}${filled ? " is-full" : ""}${inWin ? " is-win" : ""}${next ? " is-next" : ""}`} style={{ ["--d" as string]: `${(i * 0.37) % 1}` }} />;
          })}
          <span className="al-lstm__win" style={{ ["--k" as string]: k }} />
        </div>
        <div className="al-lstm__axis" aria-hidden="true"><span>12 weeks of history</span><span>13-week forecast</span></div>
        <p className="al-lstm__status">
          <span className="al-num">{k === 0 ? "Window: weeks 1–12" : `Step ${Math.min(k, H)} of 13`}</span>
          {k > 0 && <span> · window now ends on {k === 1 ? "the first forecast" : `forecast ${k}`}</span>}
        </p>
        <div className="al-lstm__ctl">
          <button type="button" className="al-btn al-btn--quiet" onClick={() => setPlaying(p => !p)} aria-pressed={playing}>{playing ? "Pause" : "Play"}</button>
          <button type="button" className="al-btn al-btn--quiet" onClick={() => { setPlaying(false); setK(v => Math.min(H, v + 1)); }} disabled={k >= H}>Step</button>
          <button type="button" className="al-btn al-btn--quiet" onClick={() => { setPlaying(false); setK(0); }} disabled={k === 0}>Reset</button>
          <span className="al-lstm__note">Evaluated on held-out weeks and a rolling-origin backtest against naive baselines.</span>
        </div>
      </div>
      <div className="al-cap__foot">{moduleLink("/forecasting", "Open Forecasting")}</div>
    </>
  );
}

/* ── Routes: nearest-neighbour tour on straight lines ───────────────────────── */
/** Four barangays small enough for a readable straight-line tour (at most 35 establishments each). */
const ROUTE_MAX_STOPS = 35;
const ROUTE_BRGY = BARANGAY_COUNTS.filter(b => b.stated && b.total <= ROUTE_MAX_STOPS)
  .sort((a, b) => b.total - a.total).slice(0, 4);
const KM_PER_UNIT = BLOCK_KM;
/** The route map's aspect (width / height), from .al-route__map. */
const ROUTE_MAP_ASPECT = 0.52;
/** Frames a barangay's sites with a margin, at the map's aspect, never narrower than ~1.2 km. */
function frameFor(ids: number[]) {
  const us = ids.map(i => SITE_LIST[i].u), vs = ids.map(i => SITE_LIST[i].v);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  let w = Math.max((u1 - u0) * 1.35, 1.2 / KM_PER_UNIT);
  let h = (v1 - v0) * 1.2;
  if (w / h < ROUTE_MAP_ASPECT) w = h * ROUTE_MAP_ASPECT; else h = w / ROUTE_MAP_ASPECT;
  return { u0: cu - w / 2, u1: cu + w / 2, v0: cv - h / 2, v1: cv + h / 2 };
}
function RouteView({ reduce, moduleLink }: ML & { reduce: boolean }) {
  const [b, setB] = useState(ROUTE_BRGY[0].b);
  const ids = useMemo(() => SITE_LIST.filter(s => s.b === b).map(s => s.i), [b]);
  const [start, setStart] = useState<number>(ids[0]);
  useEffect(() => { setStart(ids.reduce((best, i) => (SITE_LIST[i].v < SITE_LIST[best].v ? i : best), ids[0])); }, [ids]);
  const tour = useMemo(() => (ids.includes(start) ? nearestNeighbourTour(ids, start) : []), [ids, start]);
  const km = tour.slice(1).reduce((s, id, i) => {
    const a = SITE_LIST[tour[i]], c = SITE_LIST[id];
    return s + Math.hypot(c.u - a.u, c.v - a.v) * KM_PER_UNIT;
  }, 0);
  const on = [true, true, true];
  const path = tour.map(i => `${SITE_LIST[i].u * S},${SITE_LIST[i].v * S}`).join(" ");
  const frame = useMemo(() => frameFor(ids), [ids]);
  return (
    <>
      <Head title="Route optimization" tag="ROAD">
        The workspace first prioritizes establishments by estimated WCO and road distance, then orders the chosen
        pick-ups nearest-neighbour: from the start, always to the closest unvisited stop. It measures
        &ldquo;closest&rdquo; on OSRM road distances and states the tour is not guaranteed optimal. This miniature uses straight lines between registry locations. Choose a barangay, or click a site
        to start there.
      </Head>
      <div className="al-route">
        <div className="al-route__map">
          <PlateMap2D on={on} focus={b} bounds={frame} title={`Nearest-neighbour tour through the ${ids.length} registry sites in ${SITE_LIST[ids[0]].barangay}`} onDot={i => { if (SITE_LIST[i].b === b) setStart(i); }}>
            <polyline key={`${b}-${start}`} points={path} className={`al-route__line${reduce ? "" : " is-draw"}`} pathLength={1} strokeWidth={(frame.u1 - frame.u0) * S * 0.0105} />
            {start != null && <circle cx={SITE_LIST[start].u * S} cy={SITE_LIST[start].v * S} r={(frame.u1 - frame.u0) * S * 0.04} className="al-route__start" />}
          </PlateMap2D>
        </div>
        <div className="al-route__ctl">
          <div className="al-seg" role="radiogroup" aria-label="Barangay">
            {ROUTE_BRGY.map(x => (
              <button key={x.b} type="button" role="radio" aria-checked={x.b === b} onClick={() => setB(x.b)}>{x.name}</button>
            ))}
          </div>
          <dl className="al-route__stats">
            <div><dt>Stops</dt><dd className="al-num">{tour.length}</dd></div>
            <div><dt>Straight-line length</dt><dd className="al-num">{km.toFixed(2)} km <Prov tag="STRAIGHT" /></dd></div>
          </dl>
          <p>The workspace adds the start point, truck capacity (optionally filled using next week&apos;s forecast), road
            geometry and turn-by-turn navigation.</p>
          {moduleLink("/routes", "Open Route Optimization")}
        </div>
      </div>
    </>
  );
}

/* ── Biodiesel: molecule + the thesis's CHEMCAD results by establishment type ─── */
const SIM_ROWS = TYPES.map(t => ({ type: t, ref: categoryReference(TYPE_TO_CATEGORY[t]) }));
const rng = (r: Range) => `${r.min.toFixed(2)}–${r.max.toFixed(2)}`;

function BioView({ reduce, moduleLink }: { reduce: boolean } & ML) {
  const [focus, setFocus] = useState<Part | null>(null);
  const spin = useRef({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  function key(e: KeyboardEvent) {
    const d = 0.12;
    if (e.key === "ArrowLeft") spin.current.y -= d; else if (e.key === "ArrowRight") spin.current.y += d;
    else if (e.key === "ArrowUp") spin.current.x -= d; else if (e.key === "ArrowDown") spin.current.x += d;
    else return;
    e.preventDefault();
  }
  return (
    <>
      <Head title="Biodiesel production modeling" tag="SIMULATED">
        Biodiesel is made by transesterification: the oil&apos;s triglycerides react with methanol to give fatty-acid
        methyl esters and glycerol. The study simulated that process in CHEMCAD 8.1.1 for nine laboratory WCO
        samples, three per establishment type. ATLAS does not run the simulation; it uses the results as
        references for each type.
      </Head>
      <div className="al-bio">
        <div
          className="al-bio__mol" tabIndex={0} role="img"
          aria-label={`${MOLECULE_FACTS.name}, ${MOLECULE_FACTS.formula}. Drag or use the arrow keys to rotate.`}
          onKeyDown={key}
          onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
          onPointerMove={e => {
            if (!drag.current) return;
            spin.current.y += (e.clientX - drag.current.x) * 0.004;
            spin.current.x += (e.clientY - drag.current.y) * 0.004;
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
        >
          <Stage scene={a => <Molecule active={a} reduce={reduce} focus={focus} spin={spin} />} fallback={<MoleculeFallback />} />
          <span className="al-bio__hint">Drag to rotate</span>
        </div>
        <div className="al-bio__side">
          <p className="al-bio__name"><b>{MOLECULE_FACTS.name}</b> <span className="al-num">C<sub>19</sub>H<sub>36</sub>O<sub>2</sub></span></p>
          <p className="al-bio__sub">One of the methyl esters biodiesel is made of. Carbon and oxygen shown; hydrogens left out.</p>
          <div className="al-bio__parts" role="group" aria-label="Highlight part of the molecule">
            {MOLECULE_FACTS.parts.map(p => (
              <button key={p.id} type="button" aria-pressed={focus === p.id} onClick={() => setFocus(f => (f === p.id ? null : p.id))}>
                <i className={`al-swatch al-swatch--${p.id}`} aria-hidden="true" />{p.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="al-sim">
        <div className="al-sim__scroll">
          <table className="al-sim__table">
            <caption>CHEMCAD results by establishment type, lowest to highest of its three samples <Prov tag="SIMULATED" /></caption>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Methyl oleate yield<small>% of WCO feed</small></th>
                <th scope="col">Ester content<small>wt%</small></th>
                <th scope="col">Acid number<small>mg KOH/g</small></th>
              </tr>
            </thead>
            <tbody>
              {SIM_ROWS.map(({ type, ref }) => (
                <tr key={type}>
                  <th scope="row"><i className="al-swatch" style={{ background: TYPE_COLOR[TYPES.indexOf(type)] }} aria-hidden="true" />{TYPE_LABEL[type]}</th>
                  <td className="al-num" data-label="Methyl oleate yield, %">{rng(ref.yieldPct)}</td>
                  <td className="al-num" data-label="Ester content, wt%">{rng(ref.esterPct)}</td>
                  <td className="al-num" data-label="Acid number, mg KOH/g">{rng(ref.acidNumber)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="al-sim__foot">
          <p>Methyl oleate is the only ester in the simulation, so ester content is not a total-FAME result, and the
            acid number is calculated from leftover oleic acid. These are simulations of laboratory samples, not fuel
            tests or a standards check. Forecasting applies the yields to an establishment&apos;s forecast volume.</p>
          {moduleLink("/forecasting", "Open Forecasting")}
        </div>
      </div>
    </>
  );
}

function MoleculeFallback() {
  // Flat projection of the same skeleton for browsers without WebGL.
  const { atoms, bonds } = SKELETON;
  const xs = atoms.map(a => a.p[0]), ys = atoms.map(a => -a.p[1]);
  const x0 = Math.min(...xs) - 1.5, y0 = Math.min(...ys) - 1.5;
  const vb = `${x0} ${y0} ${Math.max(...xs) + 1.5 - x0} ${Math.max(...ys) + 1.5 - y0}`;
  return (
    <svg className="al-mol2d" viewBox={vb} role="img" aria-label={`${MOLECULE_FACTS.name} skeleton`}>
      {bonds.map((b, i) => <line key={i} x1={atoms[b.a].p[0]} y1={-atoms[b.a].p[1]} x2={atoms[b.b].p[0]} y2={-atoms[b.b].p[1]} className={`is-${b.part}`} />)}
      {atoms.map((a, i) => <circle key={i} cx={a.p[0]} cy={-a.p[1]} r={a.el === "O" ? 0.55 : 0.45} className={a.el === "O" ? "is-o" : ""} />)}
    </svg>
  );
}