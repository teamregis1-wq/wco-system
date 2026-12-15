"use client";

/**
 * Public landing page: Batangas City at night as a 3D plate with the registry's 368 establishments, then
 * what ATLAS is for, its five capabilities working in miniature, the cycle from frying pan to the biodiesel
 * study, what the public catalog shows, why it matters and what it does not claim, and the real modules.
 *
 * Data rule: the public page uses the registry only (type, barangay, OpenStreetMap location). WCO quantities are
 * synthetic and stay behind sign-in; the CHEMCAD results are the study's simulations of laboratory samples,
 * labelled SIMULATED (lib/forecast/biodiesel-reference.ts). The signed-in workspace
 * starts at /dashboard. The earlier landing's unused components are archived in archive/frontend-legacy-landing/.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDown, ArrowRight, Pause, Play } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { LogoWordmark } from "@/components/layout/Logo";
import AuthPopover from "@/components/auth/AuthPopover";
import { useReducedMotion } from "@/components/atlas-landing/use-in-view";
import { NOT_STATED, SITE_TOTAL, TYPES, TYPE_LABEL } from "@/lib/landing-catalog";
import { displayFont } from "@/components/atlas-landing/font";
import Stage from "@/components/atlas-landing/Stage";
import PlateMap2D from "@/components/atlas-landing/PlateMap2D";
import Capabilities from "@/components/atlas-landing/Capabilities";
import Insights from "@/components/atlas-landing/Insights";
import Explore from "@/components/atlas-landing/Explore";
import { Prov } from "@/components/atlas-landing/Prov";
import { STAGES } from "@/components/atlas-landing/cycle-data";
import { HEX_CELL_M, IMAGERY_CREDIT, TYPE_COUNT, UNSTATED_COUNT } from "@/components/atlas-landing/geo";
import { TYPE_COLOR } from "@/components/atlas-landing/palette";
import type { Pick } from "@/components/atlas-landing/CityPlate";
import "@/components/atlas-landing/atlas-landing.css";

const CityPlate = dynamic(() => import("@/components/atlas-landing/CityPlate"), { ssr: false });
const Droplet = dynamic(() => import("@/components/atlas-landing/Droplet"), { ssr: false });
const Cycle = dynamic(() => import("@/components/atlas-landing/Cycle"), { ssr: false });

const NAV = [
  ["about", "About"], ["capabilities", "Capabilities"], ["how", "How it works"],
  ["data", "Data"], ["significance", "Significance"], ["explore", "Modules"],
] as const;

/** The thesis's eight research questions, as objectives (Chapter 1, Statement of the Problem). */
const OBJECTIVES = [
  "Compare five cities of Batangas Province by location, establishment type and monthly WCO generation, and select one.",
  "Build an establishment-level dataset for the selected city: location, type and weekly WCO generation.",
  "Forecast weekly WCO generation with an LSTM model and measure its accuracy (MAE, RMSE, R²).",
  "Identify potential collection hotspots with GIS: Getis-Ord Gi* and kernel density estimation.",
  "Plan collection routes on the road network from estimated availability and route accessibility.",
  "Measure the free fatty acid content, viscosity and density of collected WCO samples.",
  "Simulate biodiesel production from those samples in CHEMCAD: conversion, yield, mass and energy balances.",
  "Compare the simulated biodiesel with B100 quality specifications.",
];

const ROLES: [string, string][] = [
  ["Admin", "Accounts and roles, the forecast model, the audit log"],
  ["Researcher", "Establishments, weekly WCO records, analysis"],
  ["Collector", "Collector Finder, trips, routes and live navigation"],
  ["Viewer", "Read-only access to every module"],
];

/** Marks [data-reveal] elements once they scroll into view (CSS animates per kind). */
function useReveal(root: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (typeof IntersectionObserver === "undefined") { items.forEach(i => { i.dataset.in = ""; }); return; }
    el.dataset.js = "";
    // A wiped heading starts fully clipped, which the observer counts as not visible: watch its parent instead.
    const byTarget = new Map<Element, HTMLElement[]>();
    items.forEach(i => {
      const target = i.dataset.reveal === "wipe" && i.parentElement ? i.parentElement : i;
      byTarget.set(target, [...(byTarget.get(target) ?? []), i]);
    });
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (!e.isIntersecting) return;
        byTarget.get(e.target)?.forEach(i => { i.dataset.in = ""; });
        io.unobserve(e.target);
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -6% 0px" });
    byTarget.forEach((_, target) => io.observe(target));
    return () => io.disconnect();
  }, [root]);
}

/** Glass panels catch a soft light where the pointer is. */
function useGlassLight(root: React.RefObject<HTMLElement>, reduce: boolean) {
  useEffect(() => {
    const el = root.current;
    if (!el || reduce) return;
    function move(e: PointerEvent) {
      if (e.pointerType !== "mouse") return;
      const g = (e.target as Element | null)?.closest<HTMLElement>(".al-glass");
      if (!g) return;
      const r = g.getBoundingClientRect();
      g.style.setProperty("--mx", `${e.clientX - r.left}px`);
      g.style.setProperty("--my", `${e.clientY - r.top}px`);
    }
    el.addEventListener("pointermove", move, { passive: true });
    return () => el.removeEventListener("pointermove", move);
  }, [root, reduce]);
}

export default function LandingPage() {
  const { user, loading } = useAuth();
  const reduce = useReducedMotion();
  const page = useRef<HTMLElement>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [on, setOn] = useState([true, true, true]);
  const [pick, setPick] = useState<Pick | null>(null);
  const [energy, setEnergy] = useState(false);
  const [stage, setStage] = useState(0);
  const [tour, setTour] = useState(false);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const [scrolled, setScrolled] = useState(false);

  useReveal(page);
  useGlassLight(page, reduce);

  // Protected pages redirect here with ?signin=1: open the sign-in popover.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("signin")) {
      setAuthOpen(true);
      window.history.replaceState(null, "", "/");
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("al-smooth");
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
      const el = page.current;
      if (!el) return;
      const h = window.innerHeight, max = Math.max(1, document.documentElement.scrollHeight - h);
      el.style.setProperty("--gp", (window.scrollY / max).toFixed(4));
      // in after the hero, out over the last viewport so it never doubles the closing plate
      const fadeIn = (window.scrollY - h * 0.45) / (h * 0.5), fadeOut = (max - window.scrollY - h * 0.6) / (h * 0.6);
      el.style.setProperty("--gv", Math.min(1, Math.max(0, Math.min(fadeIn, fadeOut))).toFixed(3));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { root.classList.remove("al-smooth"); window.removeEventListener("scroll", onScroll); };
  }, []);

  // Cycle tour: advances a stage every few seconds until paused or interacted with.
  useEffect(() => {
    if (!tour) return;
    const id = window.setInterval(() => setStage(s => (s + 1) % STAGES.length), 4200);
    return () => window.clearInterval(id);
  }, [tour]);

  const openAuth = useCallback(() => {
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    setAuthOpen(true);
  }, [reduce]);

  const cta = (cls: string, label = "Explore ATLAS") => user
    ? <Link href="/dashboard" className={cls}>{label}<ArrowRight aria-hidden="true" size={18} strokeWidth={2.2} /></Link>
    : <button type="button" onClick={openAuth} className={cls} disabled={loading}>{label}<ArrowRight aria-hidden="true" size={18} strokeWidth={2.2} /></button>;

  const moduleLink = (href: string, label: string) => user
    ? <Link href={href} className="al-link">{label}<ArrowRight aria-hidden="true" size={16} strokeWidth={2.2} /></Link>
    : <button type="button" className="al-link" onClick={openAuth}>{label}<ArrowRight aria-hidden="true" size={16} strokeWidth={2.2} /></button>;

  const st = STAGES[stage];
  const onPick = useCallback((p: Pick | null) => setPick(p), []);

  return (
    <main ref={page} className={`${displayFont.variable} al`}>
      <a href="#about" className="al-skip">Skip to content</a>
      {/* The city plate continues under every section below the hero: dimmed, drifting with scroll. */}
      <div className="al-ground" aria-hidden="true"><PlateMap2D on={[true, true, true]} crop={false} title="" /></div>

      {/* ── Nav ── */}
      <nav className={`al-nav${scrolled ? " is-scrolled" : ""}`} aria-label="Landing">
        <Link href="/" className="al-nav__brand" aria-label="WCO Atlas, home">
          <LogoWordmark size={34} color="#E8F3EC" subtitleColor="rgba(232,243,236,0.62)" />
        </Link>
        <ul className="al-nav__links">
          {NAV.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}
        </ul>
        <div className="al-nav__auth">
          {user && <span className="al-nav__hello">Signed in as {user.full_name}</span>}
          {user
            ? <Link href="/dashboard" className="al-btn al-btn--glass">Open app</Link>
            : <button type="button" className="al-btn al-btn--glass" onClick={() => setAuthOpen(v => !v)} aria-expanded={authOpen}>Sign in</button>}
          <AuthPopover open={authOpen && !user} onClose={() => setAuthOpen(false)} />
        </div>
      </nav>

      {/* ── Hero: the city at night ── */}
      <header className="al-hero">
        <Stage
          eager
          className="al-hero__plate"
          scene={a => <CityPlate active={a} reduce={reduce} on={on} onPick={onPick} />}
          fallback={<PlateMap2D on={on} crop={false} className="al-hero__flat" title={`Map of the ${SITE_TOTAL} registry establishments in Batangas City`} />}
        >
          {pick && (
            <div className="al-tip" style={{ transform: `translate(${pick.x}px, ${pick.y}px)` }} role="status">
              <b>{TYPE_LABEL[pick.site.type]}</b>
              <span>{pick.site.barangay === NOT_STATED ? "Barangay not stated" : pick.site.barangay}</span>
              <small>OpenStreetMap location</small>
            </div>
          )}
        </Stage>
        <p className="al-sr">
          A tilted satellite view of Batangas City with the registry&apos;s {SITE_TOTAL} food establishments as glowing
          points: {TYPE_COUNT[0]} restaurants and cafés, {TYPE_COUNT[1]} fast-food outlets and {TYPE_COUNT[2]} fried-food
          establishments, mapped from OpenStreetMap. Most stand in Poblacion and Pallocan West. Columns count
          establishments in each cell of about {HEX_CELL_M} metres.
        </p>

        <div className="al-hero__copy al-glass" data-reveal="hero">
          <h1 className="al-h1">Batangas City&apos;s used cooking oil, on one living map.</h1>
          <p className="al-hero__sub">
            ATLAS profiles the {SITE_TOTAL} food establishments that generate it, finds where it concentrates,
            forecasts 13 weeks ahead and plans how to collect it.
          </p>
          <div className="al-hero__ctas">
            {cta("al-btn al-btn--primary")}
            <a href="#how" className="al-btn al-btn--ghost">See how it works<ArrowDown aria-hidden="true" size={17} strokeWidth={2.2} /></a>
          </div>
        </div>

        <div className="al-legend al-glass" data-reveal="hero">
          <div className="al-legend__head">
            <span>Establishments</span>
            <Prov tag="CATALOG" />
          </div>
          <div className="al-legend__types" role="group" aria-label="Light establishment types on the map">
            {TYPES.map((t, i) => (
              <button
                key={t} type="button" aria-pressed={on[i]} style={{ ["--c" as string]: TYPE_COLOR[i] }}
                onClick={() => setOn(o => { const n = o.slice(); n[i] = !n[i]; return n.some(Boolean) ? n : o; })}
              >
                <i aria-hidden="true" />
                <span>{TYPE_LABEL[t]}</span>
                <b className="al-num">{TYPE_COUNT[i]}</b>
              </button>
            ))}
          </div>
          <p className="al-legend__note">Columns: establishments per ~{HEX_CELL_M} m cell. OpenStreetMap locations; no volumes.</p>
        </div>
        <p className="al-hero__credit">{IMAGERY_CREDIT}</p>
      </header>

      {/* ── About ── */}
      <section id="about" className="al-sec al-about">
        <div className="al-wrap al-about__grid">
          <div className="al-about__copy">
            <h2 className="al-h2" data-reveal="wipe">Oil that goes down the drain can run an engine.</h2>
            <p className="al-lead" data-reveal="rise">
              Restaurants, fast-food outlets and fried-food stalls throw away used cooking oil every week. Poured
              away, it clogs drains and fouls water; collected, it is a feedstock for biodiesel. ATLAS, the Waste
              Cooking Oil Predictive Mapping System, is a research prototype that shows where that oil is generated
              in Batangas City, how much to expect, and how to collect it.
            </p>
            <h3 className="al-h3" data-reveal="rise">Research objectives</h3>
            <ol className="al-objectives" data-reveal="rise">
              {OBJECTIVES.map(o => <li key={o}>{o}</li>)}
            </ol>
          </div>
          <div className="al-about__side">
            <div className="al-drop" data-reveal="zoom">
              <Stage
                className="al-drop__stage"
                scene={a => <Droplet active={a} reduce={reduce} energy={energy} onToggle={() => setEnergy(v => !v)} />}
                fallback={<div className={`al-drop__flat${energy ? " is-energy" : ""}`} aria-hidden="true"><i /></div>}
              />
              <div className="al-drop__ctl">
                <button type="button" className="al-btn al-btn--quiet" aria-pressed={energy} onClick={() => setEnergy(v => !v)}>
                  {energy ? "Back to oil" : "Turn it into energy"}
                </button>
                <Prov tag="ILLUSTRATION" />
              </div>
            </div>
            <div className="al-overview al-glass" data-reveal="rise">
              <h3 className="al-h3">System overview</h3>
              <p>One registry of establishments, one map of the city, four roles. Every number carries its provenance:
                modeled, forecast, road or straight-line, estimate, simulated. The API enforces who can see and change what.</p>
              <dl className="al-roles">
                {ROLES.map(([r, d]) => <div key={r}><dt>{r}</dt><dd>{d}</dd></div>)}
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* ── Capabilities ── */}
      <section id="capabilities" className="al-sec al-capsec">
        <div className="al-wrap">
          <div className="al-sec__head">
            <h2 className="al-h2" data-reveal="wipe">Five capabilities, one registry.</h2>
            <p className="al-lead" data-reveal="rise">Each runs here in miniature on the public registry. Pick one to try it.</p>
          </div>
          <div data-reveal="zoom"><Capabilities reduce={reduce} moduleLink={moduleLink} /></div>
        </div>
      </section>

      {/* ── How it works: the cycle ── */}
      <section id="how" className="al-sec al-how">
        <div className="al-wrap">
          <div className="al-sec__head">
            <h2 className="al-h2" data-reveal="wipe">From the frying pan to the fuel study.</h2>
            <p className="al-lead" data-reveal="rise">Six stages, each feeding the next. Select a stage, on the ring or in the list.</p>
          </div>
          <div className="al-cycle" data-reveal="zoom">
            <Stage
              className="al-cycle__stage"
              scene={a => <Cycle active={a} reduce={reduce} current={stage} onSelect={i => { setTour(false); setStage(i); }} labels={labels} />}
              fallback={<CycleFlat current={stage} />}
            >
              <div className="al-cycle__labels" aria-hidden="true">
                {STAGES.map((s, i) => (
                  <span key={s.id} ref={el => { labels.current[i] = el; }} className={i === stage ? "is-on" : ""}>{s.title}</span>
                ))}
              </div>
            </Stage>
            <div className="al-cycle__side">
              <ol className="al-steps" aria-label="Stages">
                {STAGES.map((s, i) => (
                  <li key={s.id}>
                    <button type="button" aria-current={i === stage ? "step" : undefined} onClick={() => { setTour(false); setStage(i); }}>
                      <span className="al-num">{i + 1}</span>{s.title}
                    </button>
                  </li>
                ))}
              </ol>
              <div className="al-stagecard al-glass" aria-live="polite" key={st.id}>
                <div className="al-stagecard__head"><h3>{st.title}</h3><Prov tag={st.tag} /></div>
                <p>{st.text}</p>
                <dl className="al-io">
                  <div><dt>In</dt><dd>{st.io[0]}</dd></div>
                  <div><dt>Out</dt><dd>{st.io[1]}</dd></div>
                </dl>
                <div className="al-stagecard__foot">
                  {st.href && moduleLink(st.href, `Open ${st.module}`)}
                  <button type="button" className="al-btn al-btn--quiet" aria-pressed={tour} onClick={() => setTour(t => !t)}>
                    {tour ? <Pause aria-hidden="true" size={16} /> : <Play aria-hidden="true" size={16} />}
                    {tour ? "Pause tour" : "Play the cycle"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Data insights ── */}
      <section id="data" className="al-sec al-data">
        <div className="al-wrap">
          <div className="al-sec__head">
            <h2 className="al-h2" data-reveal="wipe">What the registry shows.</h2>
            <p className="al-lead" data-reveal="rise">
              Counts and places only. Volumes, hot spots and forecasts are computed from synthetic data and stay
              inside the workspace, labelled as such.
            </p>
          </div>
          <div data-reveal="zoom"><Insights /></div>
        </div>
      </section>

      {/* ── Research significance ── */}
      <section id="significance" className="al-sec al-sig">
        <div className="al-wrap al-sig__grid">
          <div>
            <h2 className="al-h2" data-reveal="wipe">Why it matters.</h2>
            <ul className="al-claims" data-reveal="rise">
              <li><b>Waste kept out of drains and waterways.</b> Oil that is collected is oil that is not poured away.</li>
              <li><b>A local feedstock for biodiesel.</b> Knowing where used oil is generated, and how much to expect,
                is the first step to planning its collection for fuel.</li>
              <li><b>Planning on evidence, at city scale.</b> ATLAS shows spatial statistics, forecasting and routing working
                on one registry: a pattern a city could adopt with observed data.</li>
            </ul>
          </div>
          <div className="al-limits al-glass" data-reveal="rise">
            <h3 className="al-h3">What this prototype does not claim</h3>
            <ul>
              <li>Every WCO quantity is synthetic, generated for this study from published generation rates. None is a
                measurement.</li>
              <li>Establishments and locations come from OpenStreetMap, not a field survey; {UNSTATED_COUNT} addresses
                name no barangay.</li>
              <li>Gi* scores are relative z-scores; KDE shows concentration, not significance.</li>
              <li>Forecasts come from synthetic history; no real-world accuracy is claimed.</li>
              <li>Routes use a nearest-neighbour heuristic, not guaranteed optimal.</li>
              <li>Biodiesel figures are CHEMCAD simulations of nine laboratory samples, three per type: not fuel tests,
                not standards checks, and not measurements of any listed establishment.</li>
              <li>ATLAS is a thesis prototype, not an official city deployment.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* ── Explore ATLAS ── */}
      <section id="explore" className="al-sec al-exp">
        <div className="al-wrap">
          <div className="al-sec__head">
            <h2 className="al-h2" data-reveal="wipe">Step into the workspace.</h2>
            <p className="al-lead" data-reveal="rise">The same modules, icons and order as the workspace dock. Each link opens the real module.</p>
          </div>
          <div data-reveal="zoom"><Explore moduleLink={moduleLink} signedIn={!!user} /></div>
        </div>
      </section>

      {/* ── Close ── */}
      <section className="al-close">
        <div className="al-close__plate" aria-hidden="true"><PlateMap2D on={[true, true, true]} crop={false} title="" /></div>
        <div className="al-wrap al-close__inner" data-reveal="rise">
          <h2 className="al-h2">See the city&apos;s oil on one map.</h2>
          <p className="al-lead">{user ? "Your workspace is ready." : "Sign in to open the workspace. An administrator assigns your role."}</p>
          {cta("al-btn al-btn--primary al-btn--xl")}
        </div>
      </section>

      <footer className="al-foot">
        <div className="al-wrap al-foot__grid">
          <div>
            <LogoWordmark size={28} color="#E8F3EC" subtitle={null} />
            <p>Waste Cooking Oil Predictive Mapping System · Batangas City · {new Date().getFullYear()}</p>
            <p>A thesis prototype. Establishment registry: {SITE_TOTAL} food establishments from OpenStreetMap; WCO quantities are synthetic.</p>
          </div>
          <dl className="al-foot__tags" aria-label="Provenance labels">
            <div><dt><Prov tag="CATALOG" /></dt><dd>Establishment registry (OpenStreetMap), no volumes</dd></div>
            <div><dt><Prov tag="SYNTHETIC" /></dt><dd>Generated for this study</dd></div>
            <div><dt><Prov tag="MODELED" /></dt><dd>Computed by a workspace analysis method</dd></div>
            <div><dt><Prov tag="FORECAST" /></dt><dd>LSTM model output</dd></div>
            <div><dt><Prov tag="ROAD" /></dt><dd>OSRM road distance, in the workspace</dd></div>
            <div><dt><Prov tag="STRAIGHT" /></dt><dd>Straight line between mapped places</dd></div>
            <div><dt><Prov tag="METHOD" /></dt><dd>A setting of the method, not a result</dd></div>
            <div><dt><Prov tag="SCHEMATIC" /></dt><dd>How a method works, no values</dd></div>
            <div><dt><Prov tag="ILLUSTRATION" /></dt><dd>A picture of an idea, not data</dd></div>
            <div><dt><Prov tag="SIMULATED" /></dt><dd>CHEMCAD simulation of lab samples</dd></div>
          </dl>
          <p className="al-foot__credit">{IMAGERY_CREDIT}</p>
        </div>
      </footer>
    </main>
  );
}

/** Cycle without WebGL: the same six stages on a flat ring. */
function CycleFlat({ current }: { current: number }) {
  const R = 38;
  return (
    <svg className="al-cycle__flat" viewBox="-50 -50 100 100" aria-hidden="true">
      <circle r={R} className="ring" />
      {STAGES.map((s, i) => {
        const a = (i / STAGES.length) * Math.PI * 2 - Math.PI / 2;
        return <circle key={s.id} cx={Math.cos(a) * R} cy={Math.sin(a) * R} r={i === current ? 6 : 4} className={`${i === current ? "is-on" : ""}${s.id === "chemcad" ? " is-sim" : ""}`} />;
      })}
    </svg>
  );
}
