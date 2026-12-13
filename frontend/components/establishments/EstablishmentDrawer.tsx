"use client";

/**
 * Add / Edit establishment (Design Update 5): one connected workflow in a right-side drawer,
 * so the shared map stays visible for picking the location.
 *
 *   Add:  1 Details · 2 Type · 3 Location · 4 Review → Save establishment
 *   Edit: one page with the same three sections → Save changes
 *
 * Only the fields the existing form already handled are asked for (name, address [optional],
 * type, WCO code, location, barangay). The WCO code is pre-filled with the next free code for
 * the chosen type (from the existing codes) and stays editable; the backend rule is unchanged.
 * There is no WCO estimate preview: the backend derives no estimate from the type (estimates are
 * the mean of an establishment's weekly records), so nothing is shown rather than re-implemented.
 * Server validation errors are mapped back to their step and field; a duplicate code offers the
 * next free one. Payload, endpoints and permissions are the existing ones (POST / PATCH /establishments).
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Crosshair, Loader2, MapPin, Search } from "lucide-react";
import { API_BASE, getToken } from "@/lib/api";
import { BARANGAYS, reverseBarangay, searchPlaces, type PlaceResult } from "@/lib/map/geocode";
import {
  CITY_EXTENT, CITY_WARNING, FIELD_STEP, checkCode, checkCoords, inBox, nearbyDuplicates, nextFreeCode, parseApiError,
} from "@/lib/establishments/establishment-form";
import { iconFor } from "@/lib/establishments/class-meta";
import { classColor, classInk, classLabel } from "@/lib/ui/tokens";
import { Button } from "@/components/ui/Button";
import { Drawer, Stepper, type Step } from "@/components/ui/Drawer";
import { GroupBox } from "@/components/ui/GroupBox";
import { InfoTip } from "@/components/ui/InfoTip";
import type { Establishment } from "@/components/establishments/dialogs";

const PickLayer = dynamic(() => import("@/components/establishments/PickLayer"), { ssr: false });

const TYPE_ORDER = ["fast_food", "restaurant", "fried_food"];
const STEPS: Step[] = [{ id: "details", label: "Details" }, { id: "type", label: "Type" }, { id: "location", label: "Location" }, { id: "review", label: "Review" }];

interface Form { name: string; address: string; type: string; wco_code: string; latitude: string; longitude: string; barangay: string }
type Errors = Partial<Record<keyof Form, string>>;

const fromEst = (e: Establishment): Form => ({
  name: e.name, address: e.address ?? "", type: e.type, wco_code: e.wco_code,
  latitude: e.latitude.toFixed(6), longitude: e.longitude.toFixed(6), barangay: e.barangay ?? "",
});

export default function EstablishmentDrawer({ initial, all, onClose, onSaved }: {
  /** null = add a new establishment. */
  initial: Establishment | null;
  /** Every establishment, active and inactive (codes are unique across all). */
  all: Establishment[];
  onClose: () => void;
  onSaved: (saved: Establishment, isNew: boolean) => void;
}) {
  const editing = !!initial;
  const [form, setForm] = useState<Form>(() => initial ? fromEst(initial)
    : { name: "", address: "", type: "", wco_code: "", latitude: "", longitude: "", barangay: "" });
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(editing ? 3 : 0);
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(!editing);
  const [detecting, setDetecting] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PlaceResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const suggested = useRef("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
  };

  const codeRows = useMemo(() => all.map(e => ({ wco_code: e.wco_code, type: e.type })), [all]);
  const barangayOptions = useMemo(() => Array.from(new Set([...BARANGAYS, ...all.map(e => e.barangay).filter((b): b is string => !!b)])).sort(), [all]);
  const counts = useMemo(() => Object.fromEntries(TYPE_ORDER.map(t => [t, all.filter(e => e.type === t && e.is_active).length])), [all]);

  // Pre-fill the next free code when the type is chosen (unless the user typed their own).
  useEffect(() => {
    if (editing || !form.type) return;
    if (!form.wco_code || form.wco_code === suggested.current) {
      const next = nextFreeCode(form.type, codeRows);
      suggested.current = next;
      setForm(f => ({ ...f, wco_code: next }));
    }
  }, [form.type, editing, codeRows, form.wco_code]);

  const lat = Number(form.latitude), lng = Number(form.longitude);
  const hasPoint = form.latitude.trim() !== "" && form.longitude.trim() !== "" && Number.isFinite(lat) && Number.isFinite(lng);
  const point = hasPoint ? { lat, lng } : null;
  const outsideCity = hasPoint && !inBox(lat, lng, CITY_EXTENT);
  const dups = useMemo(() => (hasPoint ? nearbyDuplicates(form.name, lat, lng, all, initial?.id) : []), [hasPoint, form.name, lat, lng, all, initial?.id]);
  const codeError = editing ? null : (form.wco_code ? checkCode(form.wco_code, codeRows) : null);

  async function setPoint(la: number, ln: number, detect = true) {
    setForm(f => ({ ...f, latitude: la.toFixed(6), longitude: ln.toFixed(6) }));
    setErrors(e => ({ ...e, latitude: undefined, longitude: undefined }));
    if (!detect) return;
    setDetecting(true);
    const b = await reverseBarangay(la, ln, barangayOptions);
    setDetecting(false);
    if (b) setForm(f => ({ ...f, barangay: b }));
  }

  async function runSearch() {
    if (!q.trim()) return;
    setSearching(true);
    try { setResults(await searchPlaces(q.trim())); } catch { setResults([]); }
    finally { setSearching(false); }
  }

  /** Blocking checks per step (warnings never block). */
  function validate(s: number): Errors {
    const e: Errors = {};
    if (s === 0 || s === 3) {
      if (!form.name.trim()) e.name = "Enter the establishment name.";
      else if (form.name.trim().length > 200) e.name = "At most 200 characters.";
      if (form.address.length > 500) e.address = "At most 500 characters.";
    }
    if (s === 1 || s === 3) {
      if (!form.type) e.type = "Choose the establishment type.";
      if (!editing) { const c = checkCode(form.wco_code, codeRows); if (c) e.wco_code = c; }
    }
    if (s === 2 || s === 3) Object.assign(e, checkCoords(form.latitude, form.longitude));
    if (form.barangay.length > 120) e.barangay = "At most 120 characters.";
    return e;
  }

  function next() {
    const e = validate(step);
    setErrors(e);
    if (Object.keys(e).length) return;
    const n = step + 1;
    setStep(n); setReached(r => Math.max(r, n));
    if (n === 2 && !hasPoint) setPicking(true);
  }

  async function save() {
    const e = validate(3);
    setErrors(e); setGeneral(null);
    if (Object.keys(e).length) { if (!editing) setStep(Math.min(...Object.keys(e).map(k => FIELD_STEP[k] ?? 3))); return; }
    const body: Record<string, unknown> = {
      name: form.name.trim(), type: form.type,
      latitude: Number(form.latitude), longitude: Number(form.longitude),
      // consent_given is deliberately not sent (the form does not collect it), as before.
    };
    if (form.address.trim() || initial?.address) body.address = form.address.trim() || null;
    if (form.barangay || initial?.barangay) body.barangay = form.barangay || null;
    if (!editing) body.wco_code = form.wco_code.trim();
    setBusy(true);
    try {
      // Two literal calls (the frontend/backend contract test reads each path and method).
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` };
      const res = editing
        ? await fetch(`${API_BASE}/establishments/${initial!.id}`, { method: "PATCH", headers, body: JSON.stringify(body) })
        : await fetch(`${API_BASE}/establishments`, { method: "POST", headers, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const { message, fields } = parseApiError(res.status, json);
        setErrors(fields as Errors);
        setGeneral(message);
        const steps = Object.keys(fields).map(k => FIELD_STEP[k]).filter(s => s != null);
        if (!editing && steps.length) setStep(Math.min(...steps));
        return;
      }
      onSaved(json as Establishment, !editing);
    } catch (err) {
      setGeneral(`Could not reach the server: ${String(err).replace(/^(Type)?Error:\s*/, "")}`);
    } finally { setBusy(false); }
  }

  // ── Sections ──────────────────────────────────────────────────────────────
  const fieldError = (k: keyof Form) => errors[k] && <span className="fld__err" role="alert">{errors[k]}</span>;

  const details = (
    <GroupBox level={3} label="Details" variant="tint">
      <div className="fld-grid">
        <label className="fld">
          <span className="fld__label">Name <span aria-hidden>*</span></span>
          <input className="ws-input" value={form.name} maxLength={200} aria-invalid={!!errors.name} autoComplete="off"
            onChange={e => set("name", e.target.value)} placeholder="e.g. Jollibee Batangas City" />
          {fieldError("name")}
        </label>
        <label className="fld">
          <span className="fld__label">Address <span className="t-meta">optional</span></span>
          <input className="ws-input" value={form.address} maxLength={500} aria-invalid={!!errors.address}
            onChange={e => set("address", e.target.value)} />
          {fieldError("address")}
        </label>
      </div>
    </GroupBox>
  );

  const typeSection = (
    <GroupBox level={3} label="Type" variant="tint">
      <div className="type-cards" role="radiogroup" aria-label="Establishment type" aria-invalid={!!errors.type}>
        {TYPE_ORDER.map(t => {
          const Icon = iconFor(t);
          return (
            <button key={t} type="button" role="radio" aria-checked={form.type === t} className="type-card"
              style={{ ["--tc" as string]: classColor[t], ["--tci" as string]: classInk[t] }} onClick={() => set("type", t)}>
              <span className="type-card__icon" aria-hidden><Icon size={20} strokeWidth={1.75} /></span>
              <span className="type-card__name">{classLabel[t]}</span>
              <span className="type-card__count atlas-mono">{counts[t] ?? 0} active</span>
            </button>
          );
        })}
      </div>
      {fieldError("type")}
      <label className="fld" style={{ marginTop: 12 }}>
        <span className="fld__label">WCO code <span aria-hidden>*</span>
          <InfoTip label="About the WCO code">Unique ID used in imports, exports and records. Suggested: the next free code for this type; you can change it.</InfoTip>
        </span>
        <input className="ws-input atlas-mono" value={form.wco_code} maxLength={20} readOnly={editing} aria-invalid={!!(errors.wco_code || codeError)}
          onChange={e => set("wco_code", e.target.value.toUpperCase())} style={{ width: 160 }} />
        {editing ? <span className="t-meta">The code cannot be changed after the establishment is created.</span>
          : (errors.wco_code || codeError) && (
            <span className="fld__err" role="alert">
              {errors.wco_code ?? codeError}{" "}
              {form.type && <button type="button" className="link-btn" onClick={() => { const n = nextFreeCode(form.type, codeRows); suggested.current = n; set("wco_code", n); }}>
                Use {nextFreeCode(form.type, codeRows)}</button>}
            </span>
          )}
      </label>
    </GroupBox>
  );

  const location = (
    <GroupBox level={3} label="Location" variant="tint">
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Button size="sm" variant={picking ? "primary" : "secondary"} icon={Crosshair} aria-pressed={picking} onClick={() => setPicking(p => !p)}>
            {picking ? "Click the map to place it" : "Pick on map"}
          </Button>
          <span className="t-meta">or search, or type the coordinates</span>
        </div>
        <form className="fld" onSubmit={e => { e.preventDefault(); void runSearch(); }}>
          <span className="fld__label">Search a place</span>
          <span style={{ display: "flex", gap: 6 }}>
            <input className="ws-input" style={{ flex: 1 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Street, landmark or barangay" />
            <Button size="sm" type="submit" icon={searching ? Loader2 : Search} disabled={searching || !q.trim()}>Search</Button>
          </span>
          {results && (results.length ? (
            <ul className="place-results">
              {results.map(r => (
                <li key={`${r.lat},${r.lon}`}>
                  <button type="button" onClick={() => { void setPoint(Number(r.lat), Number(r.lon)); setResults(null); }}>
                    <MapPin size={14} aria-hidden /> <span>{r.display_name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <span className="t-meta">No places found.</span>)}
        </form>
        <div className="fld-grid fld-grid--2">
          <label className="fld">
            <span className="fld__label">Latitude <span aria-hidden>*</span></span>
            <input className="ws-input atlas-mono" inputMode="decimal" value={form.latitude} aria-invalid={!!errors.latitude}
              onChange={e => set("latitude", e.target.value)} onBlur={() => hasPoint && void setPoint(lat, lng)} placeholder="13.756500" />
          </label>
          <label className="fld">
            <span className="fld__label">Longitude <span aria-hidden>*</span></span>
            <input className="ws-input atlas-mono" inputMode="decimal" value={form.longitude} aria-invalid={!!errors.longitude}
              onChange={e => set("longitude", e.target.value)} onBlur={() => hasPoint && void setPoint(lat, lng)} placeholder="121.058300" />
          </label>
        </div>
        {(errors.latitude || errors.longitude) && <span className="fld__err" role="alert">{errors.latitude ?? errors.longitude}</span>}
        {outsideCity && !errors.latitude && <div className="fld__warn" role="status"><AlertTriangle size={14} aria-hidden /> {CITY_WARNING}</div>}
        {dups.length > 0 && (
          <div className="fld__warn" role="status">
            <AlertTriangle size={14} aria-hidden />
            <span>Possible duplicate: {dups.slice(0, 2).map(d => `${d.name} (${d.wco_code}, ${Math.round(d.d)} m away)`).join("; ")}. You can still save.</span>
          </div>
        )}
        <label className="fld">
          <span className="fld__label">Barangay {detecting && <span className="t-meta">detecting…</span>}</span>
          <select className="ws-select" value={form.barangay} onChange={e => set("barangay", e.target.value)} disabled={detecting}>
            <option value="">Not set</option>
            {barangayOptions.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          {fieldError("barangay")}
        </label>
      </div>
    </GroupBox>
  );

  const review = (
    <div className="grps">
      {([
        ["Details", 0, [["Name", form.name], ["Address", form.address || "—"]]],
        ["Type", 1, [["Type", classLabel[form.type] ?? "—"], ["WCO code", form.wco_code]]],
        ["Location", 2, [["Coordinates", hasPoint ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : "—"], ["Barangay", form.barangay || "—"]]],
      ] as const).map(([label, s, rows]) => (
        <GroupBox level={3} key={label} label={label} variant="raised" actions={<button type="button" className="link-btn" onClick={() => setStep(s)}>Edit</button>}>
          <dl className="kv" style={{ margin: 0 }}>
            {rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className={k === "WCO code" || k === "Coordinates" ? "atlas-mono" : undefined} style={{ fontWeight: 500 }}>{v}</dd></Fragment>)}
          </dl>
        </GroupBox>
      ))}
      {(outsideCity || dups.length > 0) && (
        <div className="fld__warn" role="status"><AlertTriangle size={14} aria-hidden />
          <span>{[outsideCity ? CITY_WARNING : null, dups.length ? "A similar name exists within 20 m." : null].filter(Boolean).join(" ")}</span>
        </div>
      )}
    </div>
  );

  const footer = editing ? (
    <>
      <Button className="drawer__foot-start" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" loading={busy} onClick={() => void save()}>Save changes</Button>
    </>
  ) : (
    <>
      <Button className="drawer__foot-start" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      {step > 0 && <Button onClick={() => setStep(s => s - 1)} disabled={busy}>Back</Button>}
      {step < 3
        ? <Button variant="primary" onClick={next}>Next</Button>
        : <Button variant="primary" loading={busy} onClick={() => void save()}>Save establishment</Button>}
    </>
  );

  const stepErrors = STEPS.map((s, i) => ({ ...s, error: Object.entries(errors).some(([k, v]) => v && FIELD_STEP[k] === i) }));

  return (
    <>
      <Drawer title={editing ? `Edit ${initial!.name}` : "Add establishment"} width={460} onClose={onClose}
        subtitle={editing ? <span className="atlas-mono">{initial!.wco_code}</span> : `Step ${step + 1} of ${STEPS.length} · ${STEPS[step].label}`}
        footer={footer}>
        {!editing && <Stepper steps={stepErrors} current={step} reached={reached} onSelect={setStep} />}
        {general && <div className="fld__err fld__err--box" role="alert">{general}</div>}
        {editing ? <>{details}{typeSection}{location}</>
          : step === 0 ? details : step === 1 ? typeSection : step === 2 ? location : review}
      </Drawer>
      <PickLayer active={picking && (editing || step === 2)} point={point} type={form.type || "restaurant"}
        onPick={(la, ln) => void setPoint(la, ln)} />
    </>
  );
}
