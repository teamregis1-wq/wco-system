"use client";

/**
 * Data insights from the public catalog only: the catalog's figures (digits roll in when they arrive), the type
 * split (which doubles as the filter), establishments per barangay linked to the map, and the forecast
 * horizon as a schematic with no values (forecasts are synthetic-data products that stay behind sign-in).
 */
import { useEffect, useRef, useState } from "react";
import { BARANGAYS, TYPES, TYPE_LABEL } from "@/lib/landing-catalog";
import { BARANGAY_COUNTS, TYPE_COUNT } from "./geo";
import PlateMap2D from "./PlateMap2D";
import { Prov, type ProvTag } from "./Prov";
import { TYPE_COLOR } from "./palette";

/**
 * A catalog figure. The true value is always what is rendered (server, no-JS, print, reduced motion); when the
 * ledger first scrolls into view its digits roll up into place, so the animation never shows a wrong number.
 */
function Figure({ n, label, tag, run, delay }: { n: number; label: string; tag: ProvTag; run: boolean; delay: number }) {
  return (
    <div className="al-fig">
      <dt>{label} <Prov tag={tag} /></dt>
      <dd className={`al-fig__n${run ? " is-roll" : ""}`} aria-label={String(n)}>
        {String(n).split("").map((d, i) => (
          <span key={i} aria-hidden="true" style={{ ["--d" as string]: `${delay + i * 70}ms` }}>{d}</span>
        ))}
      </dd>
    </div>
  );
}
export default function Insights() {
  const ledger = useRef<HTMLDListElement>(null);
  const [run, setRun] = useState(false);
  const [on, setOn] = useState([true, true, true]);
  const [hover, setHover] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const focus = hover ?? pinned;

  useEffect(() => {
    const el = ledger.current;
    if (!el || typeof IntersectionObserver === "undefined") { setRun(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setRun(true); io.disconnect(); } }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const max = Math.max(...BARANGAY_COUNTS.map(b => b.total));
  const shown = on.reduce((s, x, t) => s + (x ? TYPE_COUNT[t] : 0), 0);
  const focusRow = focus != null ? BARANGAY_COUNTS[focus] : null;

  return (
    <>
      <dl ref={ledger} className="al-ledger al-glass">
        <Figure n={120} label="establishments" tag="CATALOG" run={run} delay={0} />
        <Figure n={BARANGAYS.length} label="barangays" tag="CATALOG" run={run} delay={120} />
        <Figure n={TYPES.length} label="establishment types" tag="CATALOG" run={run} delay={240} />
        <Figure n={52} label="weeks of history each" tag="SYNTHETIC" run={run} delay={360} />
        <Figure n={13} label="weeks forecast ahead" tag="METHOD" run={run} delay={480} />
      </dl>

      <div className="al-ins">
        <div className="al-ins__chart al-glass">
          <div className="al-ins__head">
            <h3>Establishments by type and barangay</h3>
            <Prov tag="CATALOG" />
          </div>
          <div className="al-split" role="group" aria-label="Show establishment types">
            {TYPES.map((t, i) => (
              <button
                key={t} type="button" aria-pressed={on[i]} style={{ flexGrow: TYPE_COUNT[i], ["--c" as string]: TYPE_COLOR[i] }}
                onClick={() => setOn(o => { const n = o.slice(); n[i] = !n[i]; return n.some(Boolean) ? n : o; })}
              >
                <span className="al-num">{TYPE_COUNT[i]}</span> {TYPE_LABEL[t]}
              </button>
            ))}
          </div>
          <p className="al-ins__hint">Select a type to hide or show it. Point at a barangay, or select it, to find its establishments on the map.</p>
          <ul className="al-bars" onPointerLeave={() => setHover(null)}>
            {BARANGAY_COUNTS.map(b => {
              const n = b.byType.reduce((s, c, t) => s + (on[t] ? c : 0), 0);
              return (
                <li key={b.name}>
                  <button
                    type="button" aria-pressed={pinned === b.b} className={focus === b.b ? "is-focus" : ""}
                    onPointerEnter={() => setHover(b.b)} onFocus={() => setHover(b.b)} onBlur={() => setHover(null)}
                    onClick={() => setPinned(p => (p === b.b ? null : b.b))}
                    aria-label={`${b.name}: ${n} of the shown establishments${b.byType.map((c, t) => (on[t] && c ? `, ${c} ${TYPE_LABEL[TYPES[t]].toLowerCase()}` : "")).join("")}`}
                  >
                    <span className="al-bars__name">{b.name}</span>
                    <span className="al-bars__bar" aria-hidden="true">
                      {b.byType.map((c, t) => (on[t] && c ? <i key={t} style={{ width: `${(c / max) * 100}%`, background: TYPE_COLOR[t] }} /> : null))}
                    </span>
                    <span className="al-bars__n al-num">{n}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <figure className="al-ins__map al-glass">
          <PlateMap2D on={on} focus={focus} title={`Map of ${shown} catalog establishments${focusRow ? `, ${focusRow.name} highlighted` : ""}`} />
          <figcaption>
            <span className="al-num">{focusRow ? `${focusRow.name} · ${focusRow.byType.reduce((s, c, t) => s + (on[t] ? c : 0), 0)} shown` : `${shown} shown`}</span>
            <span>Approximate locations, placed near public landmarks; not surveyed.</span>
          </figcaption>
        </figure>

        <div className="al-ins__fc al-glass">
          <div className="al-ins__head">
            <h3>The forecast horizon</h3>
            <Prov tag="SCHEMATIC" />
          </div>
          <Horizon />
          <p>Each establishment has 52 weeks of synthetic history in the demo. The LSTM forecasts the next 13; the band
            widens because each week builds on the last forecast. Values for every establishment and the city are in
            Forecasting after sign-in, labelled as forecasts from synthetic data.</p>
        </div>
      </div>
    </>
  );
}

function Horizon() {
  const W = 650, Hh = 120, hist = 52, fc = 13, wk = W / (hist + fc), y = 62;
  const x0 = hist * wk;
  return (
    <svg className="al-horizon" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label="Timeline: 52 weeks of history, then a 13-week forecast whose uncertainty band widens with each week">
      <path d={`M${x0} ${y} L${W} ${y - 34} L${W} ${y + 34} Z`} className="al-horizon__fan" />
      <line x1={0} y1={y} x2={x0} y2={y} className="al-horizon__hist" />
      <line x1={x0} y1={y} x2={W} y2={y} className="al-horizon__fc" />
      {Array.from({ length: hist + fc + 1 }, (_, i) => (
        <line key={i} x1={i * wk} x2={i * wk} y1={y - (i % 13 === 0 ? 9 : 4)} y2={y + (i % 13 === 0 ? 9 : 4)} className={i > hist ? "al-horizon__tk is-fc" : "al-horizon__tk"} />
      ))}
      <line x1={x0} x2={x0} y1={14} y2={Hh - 14} className="al-horizon__now" />
      <text x={4} y={20} className="al-horizon__lbl">52 weeks of history</text>
      <text x={x0 + 8} y={20} className="al-horizon__lbl is-fc">13 weeks ahead</text>
      <text x={x0 - 6} y={Hh - 4} className="al-horizon__lbl" textAnchor="end">last observed week</text>
    </svg>
  );
}
