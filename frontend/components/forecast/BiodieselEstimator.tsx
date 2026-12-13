"use client";

/**
 * Biodiesel potential (Forecasting module, one establishment), in four parts:
 *
 * 1 · Forecast input     one week's LSTM forecast (litres that week), picked on a strip of the forecast weeks
 *                        already on screen, never a second forecast and never the period total. The volume can
 *                        be edited as a scenario; the week's LSTM value stays named on the card and one click
 *                        restores it.
 * 2 · Production estimates  WCO mass and methyl oleate-equivalent production for that volume (the headline),
 *                        plus the category's simulated ester content and acid number.
 * 3 · WCO quality profile  the category's laboratory reference ranges: density, FFA, dynamic viscosity.
 * 4 · Calculation details  method, assumptions, laboratory references and the CHEMCAD simulation, each with
 *                        the category's per-sample values (and, for the method, this volume's per-sample result).
 *
 * All reference values and both formulas come from lib/forecast/biodiesel-reference.ts (thesis §4.6–4.8): one range per
 * establishment category, from its three laboratory samples and their CHEMCAD simulations. They are never
 * presented as measurements of the selected establishment.
 */
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ProvenanceChip, type Provenance } from "@/components/ui/Chip";
import { InfoTip } from "@/components/ui/InfoTip";
import { SettleValue } from "@/components/ui/SettleValue";
import { MTh } from "@/components/ui/DataTable";
import { estimateBiodiesel, referenceForType, sampleEstimates, type Range } from "@/lib/forecast/biodiesel-reference";
import { fmtLWeek } from "@/lib/format";

const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const F1 = nf(1), F2 = nf(2), F4 = nf(4);
const range = (r: Range, f = F2) => `${f.format(r.min)}–${f.format(r.max)}`;
const round1 = (v: number) => Math.round(v * 10) / 10;

/** The Sunday that closes the week starting on `monday` ("YYYY-MM-DD"). */
function weekEnd(monday: string): Date {
  const d = new Date(`${monday}T00:00:00`);
  d.setDate(d.getDate() + 6);
  return d;
}

/** Short week range: "Nov 16 – 22, 2026", or "Nov 30 – Dec 6, 2026" across months. */
function weekRange(monday: string): string {
  const a = new Date(`${monday}T00:00:00`), b = weekEnd(monday);
  const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${md(a)} – ${a.getMonth() === b.getMonth() ? b.getDate() : md(b)}, ${b.getFullYear()}`;
}

export default function BiodieselEstimator({ establishmentName, type, points }: {
  establishmentName: string;
  type: string;
  /** The LSTM forecast on screen, one point per week (week = Monday "YYYY-MM-DD", value = litres that week). */
  points: { week: string; value: number }[];
}) {
  const ref = useMemo(() => referenceForType(type), [type]);
  const uid = useId();
  // The forecast week whose predicted litres feed the estimate (first week by default).
  const [wi, setWi] = useState(0);
  // null = that week's LSTM value; a string = the user's scenario as typed.
  const [draft, setDraft] = useState<string | null>(null);
  const sig = points.map(p => `${p.week}:${p.value}`).join("|");
  // A new establishment or forecast starts again from its first week; a shorter period keeps the week if it is still shown.
  useEffect(() => { setWi(0); }, [establishmentName]);
  useEffect(() => { setWi(i => (i < points.length ? i : 0)); }, [points.length]);
  // Another week, establishment or forecast starts again from the LSTM value.
  useEffect(() => { setDraft(null); }, [establishmentName, sig, wi]);

  const week = points[Math.min(wi, points.length - 1)];
  const forecastWeek = week.value;
  const lstm = round1(forecastWeek);
  const parsed = draft == null ? forecastWeek : Number(draft);
  const valid = draft == null || (draft.trim() !== "" && Number.isFinite(parsed) && parsed >= 0);
  const volume = valid ? parsed : null;
  const scenario = draft != null && valid && Math.abs(parsed - lstm) > 1e-9;
  const est = useMemo(() => (ref && volume != null ? estimateBiodiesel(volume, ref) : null), [ref, volume]);
  const perSample = useMemo(() => (ref && volume != null ? sampleEstimates(volume, ref) : null), [ref, volume]);

  const range7 = weekRange(week.week);
  const lo = Math.min(...points.map(p => p.value)), hi = Math.max(...points.map(p => p.value));
  const barH = (v: number) => (hi > lo ? 28 + ((v - lo) / (hi - lo)) * 72 : 64);
  const weekKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = points.length;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (wi + 1) % n
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (wi + n - 1) % n
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setWi(next);
    (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  };

  if (!ref) {
    return (
      <section className="grp bd" aria-labelledby={`${uid}-h`}>
        <div className="grp__head"><h2 className="t-label grp__label" id={`${uid}-h`}>Biodiesel potential</h2></div>
        <p className="bd-note">No laboratory or CHEMCAD reference exists for this establishment type.</p>
      </section>
    );
  }

  const codes = `${ref.samples[0].code}–${ref.samples[ref.samples.length - 1].code}`;
  const diff = scenario ? parsed - lstm : 0;
  const diffPct = scenario && lstm > 0 ? (diff / lstm) * 100 : null;
  const sign = (v: number) => (v >= 0 ? "+" : "−");

  return (
    <section className="grp bd" aria-labelledby={`${uid}-h`}>
      <div className="bd-head">
        <h2 className="t-label grp__label" id={`${uid}-h`}>Biodiesel potential</h2>
        <p className="bd-head__sub">{establishmentName} · <b>{ref.label}</b> reference, samples {codes}</p>
      </div>

      {/* 1 · Forecast input */}
      <div className="bd-input" data-scenario={scenario || undefined}>
        <div className="bd-input__top">
          <label className="bd-input__label" htmlFor={`${uid}-v`}>Forecasted WCO generation</label>
          {scenario
            ? <span className="bd-tag" title="Estimates use the volume you entered, not the LSTM forecast">Scenario</span>
            : <ProvenanceChip kind="forecast" />}
        </div>
        {points.length > 1 && (
          <div className="bd-weeks-wrap">
            <span className="bd-weeks__cap" id={`${uid}-w`}>Forecast week</span>
            <div className="bd-weeks" role="radiogroup" aria-labelledby={`${uid}-w`} onKeyDown={weekKeys}
              style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
              {points.map((p, i) => (
                <button key={p.week} type="button" role="radio" aria-checked={i === wi} tabIndex={i === wi ? 0 : -1}
                  className="bd-weeks__btn" onClick={() => setWi(i)}
                  aria-label={`Week ${i + 1}, ${weekRange(p.week)}: ${fmtLWeek(p.value)} litres`}
                  title={`Week ${i + 1} · ${weekRange(p.week)} · ${fmtLWeek(p.value)} L`}>
                  <span className="bd-weeks__track" aria-hidden><span className="bd-weeks__bar" style={{ height: `${barH(p.value).toFixed(1)}%` }} /></span>
                  <span className="bd-weeks__n" aria-hidden>{i + 1}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="bd-input__row">
          <span className="bd-field">
            <input id={`${uid}-v`} className="bd-field__input" type="number" inputMode="decimal" min={0} step={0.1}
              value={draft ?? String(lstm)} aria-invalid={!valid || undefined} aria-describedby={`${uid}-src`}
              onChange={e => setDraft(e.target.value)} />
            <span className="bd-field__unit" aria-hidden>L</span>
          </span>
          <div className="bd-period">
            <span className="bd-period__span">Week {wi + 1}{points.length > 1 && <span className="bd-period__of"> of {points.length}</span>}</span>
            <span className="bd-period__dates">{range7}</span>
          </div>
        </div>
        {!valid && <p className="fld__err" role="alert">Enter a volume of 0 L or more.</p>}
        <div className="bd-input__foot">
          <p className="bd-input__src" id={`${uid}-src`}>
            LSTM forecast for this week <b>{fmtLWeek(forecastWeek)}&nbsp;L</b>
            {scenario
              ? <> · your scenario <b>{sign(diff)}{F1.format(Math.abs(diff))}&nbsp;L</b>{diffPct != null && <> ({sign(diff)}{F1.format(Math.abs(diffPct))}%)</>}</>
              : <>. Pick another week above, or edit the volume to test a scenario; the forecast itself does not change.</>}
          </p>
          <Button size="sm" variant="ghost" icon={RotateCcw} disabled={draft == null} onClick={() => setDraft(null)}>
            Use LSTM forecast
          </Button>
        </div>
      </div>

      {/* 2 · Production estimates */}
      <div className="bd-sec" role="group" aria-labelledby={`${uid}-est`}>
        <div className="bd-sec__head">
          <h3 className="bd-sec__title" id={`${uid}-est`}>Production estimates</h3>
          <span className="bd-sec__aside">week {wi + 1} · {volume == null ? "—" : `${F1.format(volume)} L`}</span>
        </div>
        <div className="bd-hero" aria-live="polite">
          <MetricHead label="Potential biodiesel production" kind="simulated"
            info={<>Each sample&apos;s WCO mass × its CHEMCAD final methyl oleate yield ({range(ref.yieldPct)} % of the WCO fed). Lowest and highest of the three samples, each keeping its own density and yield.</>} />
          <div className="bd-value bd-value--hero">
            <SettleValue value={est ? range(est.productionKg) : "—"} /><span className="bd-unit">kg</span>
          </div>
          <p className="bd-hero__meta">
            Methyl oleate-equivalent{est && <>, from <b>{range(est.massKg)}&nbsp;kg</b> of WCO at <b>{range(ref.yieldPct)}&nbsp;%</b>&nbsp;yield</>}
          </p>
        </div>
        <div className="bd-cards bd-cards--3" aria-live="polite">
          <Metric label="Estimated WCO mass" kind="lab" value={est ? range(est.massKg) : "—"} unit="kg"
            meta={`at ${range(ref.density, F4)} g/mL`}
            info={<>Volume × the density of each {ref.label} sample; 1 L at 1 g/mL weighs 1 kg.</>} />
          <Metric label="Ester content" kind="simulated" value={range(ref.esterPct)} unit="wt%" meta="methyl oleate in the product"
            info={<>Methyl oleate share of the ester-rich product. It is the only FAME in the CHEMCAD model, so this is not a total-FAME (EN 14103) result. Does not depend on volume.</>} />
          <Metric label="Acid number" kind="simulated" value={range(ref.acidNumber)} unit="mg KOH/g" meta="theoretical"
            info={<>Calculated from the residual oleic acid in the simulated product, not titrated. ASTM D6751-24 sets 0.50 mg KOH/g as the B100 maximum. Does not depend on volume.</>} />
        </div>
      </div>

      {/* 3 · WCO quality profile */}
      <div className="bd-sec" role="group" aria-labelledby={`${uid}-q`}>
        <div className="bd-sec__head">
          <h3 className="bd-sec__title" id={`${uid}-q`}>WCO quality profile</h3>
          <ProvenanceChip kind="lab" />
        </div>
        <div className="bd-cards bd-cards--3 bd-cards--lab">
          <Metric label="Density" value={range(ref.density, F4)} unit="g/mL" meta="25 mL pycnometer"
            info="Net sample mass over a nominal 25 mL pycnometer volume. The test temperature was not documented." />
          <Metric label="FFA content" value={range(ref.ffa)} unit="%" meta="as oleic acid"
            info="Free fatty acids, expressed as oleic acid, by AOAC 940.28 titration (BatStateU Analytical Research Center)." />
          <Metric label="Dynamic viscosity" value={range(ref.viscosity)} unit="mPa·s" meta="at 25 °C"
            info="AOAC 974.07 viscometer method at 25 °C (BatStateU Analytical Research Center)." />
        </div>
      </div>

      {/* 4 · Calculation details */}
      <div className="bd-sec" role="group" aria-labelledby={`${uid}-d`}>
        <div className="bd-sec__head"><h3 className="bd-sec__title" id={`${uid}-d`}>Calculation details</h3></div>
        <div className="bd-details">
          <Detail title="How the estimates are calculated">
            <p><b>WCO mass</b> = volume (L) × density (g/mL). <b>Production</b> = WCO mass × final methyl oleate yield ÷ 100.
              Each sample keeps its own density and yield; the cards show the lowest and highest of the three results.</p>
            <SampleTable caption={`Per sample, for ${volume == null ? "—" : `${F1.format(volume)} L`}`}
              cols={[{ label: "Density", unit: "g/mL" }, { label: "Yield", unit: "%" }, { label: "Mass", unit: "kg" }, { label: "Production", unit: "kg" }]}
              rows={ref.samples.map((s, i) => [s.code, F4.format(s.density), F2.format(s.yieldPct),
                perSample ? F2.format(perSample[i].massKg) : "—", perSample ? F2.format(perSample[i].productionKg) : "—"])} />
          </Detail>
          <Detail title="Assumptions">
            <ul>
              <li>The volume is the LSTM forecast for one week (now week {wi + 1}, {range7}), trained on the study&apos;s synthetic weekly records, unless you enter a scenario.</li>
              <li>This establishment&apos;s oil behaves like its category&apos;s three laboratory samples; its own oil was not tested.</li>
              <li>All of the volume is collected and processed under the simulated conditions, with full recovery.</li>
              <li>Production is methyl oleate-equivalent mass, not finished or quality-tested biodiesel.</li>
            </ul>
          </Detail>
          <Detail title="Laboratory references">
            <p>Thesis §4.6 (Tables 4.6.1, 4.6.3, 4.6.4). FFA by AOAC 940.28 titration and viscosity by AOAC 974.07 at 25 °C,
              BatStateU Analytical Research Center; density from net sample mass in a nominal 25 mL pycnometer.</p>
            <SampleTable caption={`${ref.label} samples`}
              cols={[{ label: "Density", unit: "g/mL" }, { label: "FFA", unit: "%" }, { label: "Viscosity", unit: "mPa·s" }]}
              rows={ref.samples.map(s => [s.code, F4.format(s.density), F2.format(s.ffa), F2.format(s.viscosity)])} />
          </Detail>
          <Detail title="CHEMCAD simulation">
            <p>Each sample was simulated in CHEMCAD 8.1.1 (thesis §4.7–4.8; Tables 4.7.7, 4.8.2, 4.8.4, 4.8.5). Methyl oleate
              is the only fatty-acid methyl ester in the component model, so ester content is not total FAME; the thesis
              compares it with the 96.5 wt% EN 14214 reference only as an indicator. The acid number assumes residual
              oleic acid is the only titratable acid; it is not an ASTM D664 or EN 14104 test.</p>
            <SampleTable caption={`${ref.label} simulations`}
              cols={[{ label: "Yield", unit: "%" }, { label: "Ester", unit: "wt%" }, { label: "Acid no.", unit: "mg KOH/g" }]}
              rows={ref.samples.map(s => [s.code, F2.format(s.yieldPct), F2.format(s.esterPct), F2.format(s.acidNumber)])} />
          </Detail>
        </div>
      </div>

      <p className="bd-note">
        Category-based estimates from laboratory samples and CHEMCAD simulations, not measurements from {establishmentName}.
        They do not establish biodiesel quality or standards compliance.
      </p>
    </section>
  );
}

/** Card label row: label with its (i), then the provenance chip when the card needs one. */
function MetricHead({ label, kind, info }: { label: string; kind?: Provenance; info: ReactNode }) {
  return (
    <div className="bd-m__head">
      <span className="bd-m__label">{label}<InfoTip label={`About ${label.toLowerCase()}`}>{info}</InfoTip></span>
      {kind && <ProvenanceChip kind={kind} />}
    </div>
  );
}

function Metric({ label, kind, value, unit, meta, info }: {
  label: string; kind?: Provenance; value: string; unit: string; meta?: ReactNode; info: ReactNode;
}) {
  return (
    <div className="bd-m">
      <MetricHead label={label} kind={kind} info={info} />
      <div className="bd-value"><SettleValue value={value} /><span className="bd-unit">{unit}</span></div>
      {meta && <p className="bd-m__meta">{meta}</p>}
    </div>
  );
}

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="bd-detail">
      <summary>{title}<ChevronDown size={16} strokeWidth={2} aria-hidden className="bd-detail__chev" /></summary>
      <div className="bd-detail__body">{children}</div>
    </details>
  );
}

function SampleTable({ caption, cols, rows }: { caption: string; cols: { label: string; unit: string }[]; rows: string[][] }) {
  return (
    <div className="bd-table">
      <table className="ws-metrics">
        <caption>{caption}</caption>
        <thead><tr><MTh label="Sample" align="left" />{cols.map(c => <MTh key={c.label} label={c.label} unit={c.unit} />)}</tr></thead>
        <tbody>
          {rows.map(r => <tr key={r[0]}>{r.map((v, i) => <td key={i} data-align={i === 0 ? "left" : "right"}>{v}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
