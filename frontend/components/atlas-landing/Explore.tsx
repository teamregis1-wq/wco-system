"use client";

/**
 * Explore ATLAS: the workspace's real module list (lib/ui/workspace-modules, same icons and descriptions as the
 * dock) as tabs, with a drawn preview of each module's layout and a working link to its route. Previews are
 * schematic on purpose: the module screens hold synthetic WCO figures, which stay behind sign-in.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MODULES } from "@/lib/ui/workspace-modules";
import { Prov } from "./Prov";
import PlateMap2D, { S } from "./PlateMap2D";
import { SITE_LIST, nearestNeighbourTour } from "./geo";

export default function Explore({ moduleLink, signedIn }: { moduleLink: (href: string, label: string) => ReactNode; signedIn: boolean }) {
  const [cur, setCur] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const m = MODULES[cur];
  const Icon = m.icon;
  function onKey(e: KeyboardEvent) {
    const n = MODULES.length;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (cur + 1) % n
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (cur + n - 1) % n
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setCur(next);
    tabs.current[next]?.focus();
  }
  return (
    <div className="al-explore">
      <div className="al-explore__dock al-glass" role="tablist" aria-label="Workspace modules" onKeyDown={onKey}>
        {MODULES.map((x, i) => {
          const I = x.icon;
          const sep = x.group === "Manage" && MODULES[i - 1]?.group === "Explore";
          return [
            sep && <span key="sep" className="al-explore__sep" aria-hidden="true" />,
            <button
              key={x.id} ref={el => { tabs.current[i] = el; }} type="button" role="tab" aria-selected={i === cur}
              aria-controls="al-explore-panel" id={`al-mod-${x.id}`} tabIndex={i === cur ? 0 : -1}
              onClick={() => setCur(i)} onPointerEnter={e => { if (e.pointerType === "mouse") setCur(i); }}
            >
              <I aria-hidden="true" size={20} strokeWidth={1.8} />
              <span>{x.short ?? x.label}</span>
            </button>,
          ];
        })}
      </div>
      <div className="al-explore__panel" role="tabpanel" id="al-explore-panel" aria-labelledby={`al-mod-${m.id}`}>
        <div className="al-explore__copy">
          <h3><Icon aria-hidden="true" size={26} strokeWidth={1.7} /> {m.label}</h3>
          <p>{m.description}.</p>
          <p className="al-explore__meta">
            {m.workspace ? "Draws on the shared city map." : "A document view over the dimmed map."}
            {m.requires === "admin" ? " Administrators only." : ""}
          </p>
          {moduleLink(m.href, `Open ${m.label}`)}
          {!signedIn && <p className="al-explore__note">Every module needs an account. You&apos;ll be asked to sign in first.</p>}
        </div>
        <div className="al-explore__shot" aria-hidden="true" key={m.id}>
          <Preview id={m.id} map={m.workspace} label={m.label} description={m.description} />
          <span className="al-explore__prov"><Prov tag="SCHEMATIC" /></span>
        </div>
      </div>
    </div>
  );
}

/** Poblacion's catalog sites in nearest-neighbour order (straight lines), for the Routes preview. */
const POB = SITE_LIST.filter(s => s.b === 0).map(s => s.i);
const TOUR = nearestNeighbourTour(POB, POB.reduce((a, i) => (SITE_LIST[i].v < SITE_LIST[a].v ? i : a), POB[0]));

/**
 * A drawn layout of the module: the shared map with the real catalog points (dimmed under document views),
 * and the module's panel titled with its real sections, taken from its description. No values anywhere.
 */
function Preview({ id, map, label, description }: { id: string; map: boolean; label: string; description: string }) {
  const parts = description.split(/,\s*|\s+and\s+/).map(p => p.trim()).filter(Boolean);
  return (
    <div className={`al-pv${map ? " is-map" : " is-doc"}`} data-mod={id}>
      <div className="al-pv__ground">
        <PlateMap2D on={[true, true, true]} title="" focus={id === "routes" ? 0 : null}>
          {id === "routes" && <polyline className="al-pv__tour" points={TOUR.map(i => `${(SITE_LIST[i].u * S).toFixed(1)},${(SITE_LIST[i].v * S).toFixed(1)}`).join(" ")} />}
        </PlateMap2D>
      </div>
      <div className="al-pv__panel">
        <b className="al-pv__title">{label}</b>
        <ul>{parts.map(p => <li key={p}>{p[0].toUpperCase() + p.slice(1)}</li>)}</ul>
        {id === "forecasting" && <svg viewBox="0 0 100 40" className="al-pv__line"><path d="M0 26 L60 22 L100 14 L100 32 L60 25 Z" className="band" /><path d="M0 26 L60 22" className="hist" /><path d="M60 22 L100 23" className="fc" /></svg>}
      </div>
    </div>
  );
}