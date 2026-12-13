"use client";

/**
 * Forecasting module (Design Update 5): three containers.
 *   Configuration    target (city total or one establishment) and forecast period (weeks 1–13)
 *   Results          recorded history vs 13-week forecast, key figures, values table
 *   Biodiesel potential  (one establishment) one forecast week's litres → WCO mass and methyl oleate-equivalent
 *                    production from the thesis's category lab and CHEMCAD references (BiodieselEstimator)
 *   Model performance  status, active model, retraining (admin and researcher only, as the API
 *                    enforces), stored held-out metrics, and the per-week backtest (weeks 1–13)
 *
 * FORECAST HORIZON = 13 WEEKS, the model's own horizon (backend FORECAST_HORIZON); a shorter period shows the
 * first steps of the same recursive forecast (no model, weight, scaler or logic changes).
 *
 * Data (existing endpoints only):
 *   city:  /wco/weekly-totals?weeks=26 (history) + /forecast/aggregate?horizon_weeks=h
 *   one:   /wco/records?establishment_id=id (history) + /forecast/{id}?horizon_weeks=h
 *   model: /forecast/training-status (metrics stored for the active model)
 *   train: POST /forecast/train
 * "Generate forecast" re-requests the forecast from those endpoints.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Crosshair, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { FORECAST_WEEKS, RETRAIN_NOTE, retrainLabel, useApiData, useEstablishments, useHotspots } from "@/lib/data";
import { classLabel } from "@/lib/ui/tokens";
import { Button, IconButton } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import { ListCard } from "@/components/ui/ListCard";
import { ClassMark, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { ProvenanceChip } from "@/components/ui/Chip";
import { fmt } from "@/components/ui/Readout";
import { GroupBox, StatTile } from "@/components/ui/GroupBox";
import { PageHeader } from "@/components/ui/PageHeader";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { toast } from "@/components/layout/Toast";
import DocPanel from "@/components/workspace/DocPanel";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { apiFetch } from "@/components/establishments/dialogs";
import type { SeriesPoint } from "@/components/forecast/ForecastSeries";
import type { MultiStep } from "@/components/forecast/BacktestPanel";
import BiodieselEstimator from "@/components/forecast/BiodieselEstimator";
import { fmtDate, fmtDateTime, fmtDay, fmtLTotal, fmtLWeek, fmtPct, fmtTime } from "@/lib/format";
import { MTh } from "@/components/ui/DataTable";

const ForecastSeries = dynamic(() => import("@/components/forecast/ForecastSeries"), { ssr: false, loading: () => <Skeleton height={260} /> });
const BacktestPanel = dynamic(() => import("@/components/forecast/BacktestPanel"), { ssr: false, loading: () => <Skeleton height={240} /> });
const EstablishmentMarkers = dynamic(() => import("@/components/workspace/EstablishmentMarkers"), { ssr: false });

const HISTORY_WEEKS = 26;
const MAX_WEEKS = FORECAST_WEEKS;
// Four periods instead of a 13-option list; a URL value in between snaps up to the next period.
const PERIODS = [1, 4, 8, MAX_WEEKS];
const snapPeriod = (h: number) => PERIODS.find(p => p >= h) ?? MAX_WEEKS;

type Metric = { mae: number | null; rmse: number | null; r2: number | null; n?: number };
interface Evaluation {
  mae: number; rmse: number; r2: number; test_samples?: number;
  one_step?: { model: Metric; naive_last_week?: Metric };
  multi_step?: MultiStep;
}
interface TrainingStatus {
  status: "idle" | "pending" | "training" | "completed" | "failed";
  metrics: Evaluation | null; error: string | null; model_version: string | null;
  active_model: { version: string; source: string; trained_at: string | null; data_cutoff_date?: string | null; note?: string } | null;
  pending_job: { change_count: number } | null;
}
interface ForecastOut { points: { week_date: string; predicted_liters: number }[]; forecast_origin: string | null; model_version: string; warnings: string[] }
interface AggregatePoint { week_date: string; total_predicted_liters: number; establishment_count: number }
interface WeeklyTotal { week_date: string; total_liters: number; count: number }
interface WcoRecord { week_date: string; quantity_liters: number }

const STATUS_TEXT: Record<TrainingStatus["status"], string> = {
  idle: "Idle", pending: "Retraining scheduled", training: "Training in progress", completed: "Last training completed", failed: "Last training failed",
};
const errText = (e: unknown) => String(e).replace(/^(Type)?Error:\s*/, "");

export default function ForecastingModule() {
  const { user } = useAuth();
  const { selectedId, select, flyTo, registerLayers, layers } = useWorkspace();
  const ests = useEstablishments();
  const hotspots = useHotspots();
  const status = useApiData<TrainingStatus>("/forecast/training-status", 10_000);

  const [weeks, setWeeks] = useState<number>(MAX_WEEKS);
  const [q, setQ] = useState("");
  // "One establishment" shows the search; the city total does not need it.
  const [pickOne, setPickOne] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [training, setTraining] = useState(false);
  const canTrain = user?.role === "admin" || user?.role === "researcher";

  // URL: ?id=<establishment>&h=<weeks 1–13>, read once per visit (a second run would read back
  // the defaults this page has just written to the URL).
  const urlRead = useRef(false);
  useEffect(() => {
    if (urlRead.current) return;
    urlRead.current = true;
    const p = new URLSearchParams(window.location.search);
    const h = Number(p.get("h"));
    if (Number.isInteger(h) && h >= 1 && h <= MAX_WEEKS) setWeeks(snapPeriod(h));
    const id = Number(p.get("id"));
    if (id) select(id);
  }, [select]);
  useEffect(() => {
    const u = new URL(window.location.href);
    if (selectedId) u.searchParams.set("id", String(selectedId)); else u.searchParams.delete("id");
    u.searchParams.set("h", String(weeks));
    window.history.replaceState(window.history.state, "", u.toString());
  }, [selectedId, weeks]);

  useEffect(() => {
    registerLayers([{ id: "establishments", label: "Establishments with records", visible: true, source: "/gis/hotspots" }]);
    return () => registerLayers([]);
  }, [registerLayers]);

  // Poll the training status while a job is queued or running.
  const busy = status.data?.status === "pending" || status.data?.status === "training";
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => status.reload(), 3000);
    return () => clearInterval(t);
  }, [busy, status]);

  const est = ests.data?.find(e => e.id === selectedId) ?? null;
  const stat = hotspots.data?.find(h => h.establishment_id === selectedId);
  const cityMax = useMemo(() => Math.max(0, ...(hotspots.data ?? []).map(h => h.avg_liters)), [hotspots.data]);

  // ── Series (existing endpoints; the forecast is requested for the chosen period, max 13 weeks) ──
  const cityHist = useApiData<WeeklyTotal[]>(est ? null : `/wco/weekly-totals?weeks=${HISTORY_WEEKS}`);
  const cityFc = useApiData<AggregatePoint[]>(est ? null : `/forecast/aggregate?horizon_weeks=${weeks}`);
  const oneHist = useApiData<WcoRecord[]>(est ? `/wco/records?establishment_id=${est.id}` : null);
  const oneFc = useApiData<ForecastOut>(est ? `/forecast/${est.id}?horizon_weeks=${weeks}` : null);

  const history: SeriesPoint[] | undefined = useMemo(() => {
    if (est) return oneHist.data?.slice().sort((a, b) => a.week_date.localeCompare(b.week_date)).slice(-HISTORY_WEEKS)
      .map(r => ({ week: r.week_date, value: r.quantity_liters }));
    return cityHist.data?.slice().sort((a, b) => a.week_date.localeCompare(b.week_date)).map(r => ({ week: r.week_date, value: r.total_liters }));
  }, [est, oneHist.data, cityHist.data]);
  // Never more than the model horizon on screen.
  const forecast: SeriesPoint[] | undefined = (est
    ? oneFc.data?.points.map(p => ({ week: p.week_date, value: p.predicted_liters }))
    : cityFc.data?.map(p => ({ week: p.week_date, value: p.total_predicted_liters })))?.slice(0, MAX_WEEKS);
  const fcError = est ? oneFc.error : cityFc.error;
  const histError = est ? oneHist.error : cityHist.error;
  const fcLoading = est ? oneFc.loading && !oneFc.data : cityFc.loading && !cityFc.data;
  const origin = est ? oneFc.data?.forecast_origin : history?.[history.length - 1]?.week;
  const included = !est ? cityFc.data?.[0]?.establishment_count : undefined;
  // When the shown forecast arrived: with a forecast on screen the header states that instead of a primary button.
  const fcData = est ? oneFc.data : cityFc.data;
  const [fcAt, setFcAt] = useState<Date | null>(null);
  useEffect(() => { setFcAt(fcData ? new Date() : null); }, [fcData]);

  const summary = useMemo(() => {
    if (!forecast?.length) return null;
    const total = forecast.reduce((s, p) => s + p.value, 0);
    const mean = total / forecast.length;
    const recent = (history ?? []).slice(-forecast.length);
    const recentMean = recent.length ? recent.reduce((s, p) => s + p.value, 0) / recent.length : null;
    return { next: forecast[0], total, mean, recentMean, recentN: recent.length,
             change: recentMean ? ((mean - recentMean) / recentMean) * 100 : null };
  }, [forecast, history]);

  // ── Target picker ─────────────────────────────────────────────────────────
  const withRecords = useMemo(() => new Set((hotspots.data ?? []).map(h => h.establishment_id)), [hotspots.data]);
  const matches = useMemo(() => {
    const w = q.trim().toLowerCase();
    if (!w) return [];
    return (ests.data ?? []).filter(e => e.is_active && `${e.name} ${e.wco_code} ${e.barangay ?? ""}`.toLowerCase().includes(w)).slice(0, 8);
  }, [q, ests.data]);
  const markerPoints = useMemo(() => (ests.data ?? []).filter(e => withRecords.has(e.id)).map(e => {
    const s = hotspots.data?.find(h => h.establishment_id === e.id);
    return { id: e.id, name: e.name, type: e.type, latitude: e.latitude, longitude: e.longitude, barangay: e.barangay,
             detail: s ? `Estimated WCO ${fmt(s.avg_liters, 1)} L/week · click to forecast` : undefined };
  }), [ests.data, hotspots.data, withRecords]);

  function pick(id: number) {
    select(id); setQ("");
    const e = ests.data?.find(x => x.id === id);
    if (e) flyTo(e.latitude, e.longitude, 16);
  }

  function generate() {
    if (est) { oneHist.reload(); oneFc.reload(); } else { cityHist.reload(); cityFc.reload(); }
    toast(`Forecast generated: ${est ? est.name : "city total"}, ${weeks} week${weeks !== 1 ? "s" : ""}.`, "info");
  }

  async function retrain() {
    setTraining(true);
    try {
      const r = await apiFetch<{ status: string }>("/forecast/train", { method: "POST" });
      toast(r?.status === "queued" ? "Retraining queued for the worker." : "Retraining started.", "info");
      status.reload();
    } catch (e) { toast(errText(e), "error"); }
    finally { setTraining(false); }
  }

  const s = status.data;
  const ev = s?.metrics ?? null;
  const targetLabel = est ? est.name : "City total";

  // ── Configuration ─────────────────────────────────────────────────────────
  const configuration = (
    <GroupBox label="Configuration" variant="tint">
      <div style={{ display: "grid", gap: 12 }}>
        <div className="fld">
          <span className="fld__label">Target</span>
          <SegmentedControl label="Forecast target" size="sm" value={est || pickOne ? "one" : "city"}
            onChange={v => { if (v === "city") { select(null); setPickOne(false); setQ(""); } else { setPickOne(true); window.setTimeout(() => document.getElementById("fc-search")?.focus(), 0); } }}
            options={[{ id: "city", label: "City total" }, { id: "one", label: "One establishment" }]} />
        </div>
        {est ? (
          <div className="fc-target">
            <span className="fc-target__name" title={est.name}>{est.name}</span>
            <span className="t-meta" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <ClassMark type={est.type} /> {classLabel[est.type] ?? est.type} · {est.barangay ?? "—"} · <span className="atlas-mono">{est.wco_code}</span>
            </span>
            <span style={{ display: "flex", gap: 4 }}>
              <IconButton size="sm" icon={Crosshair} label="Zoom to on the map" onClick={() => flyTo(est.latitude, est.longitude, 17)} />
              <IconButton size="sm" icon={X} label="Back to the city total" onClick={() => select(null)} />
            </span>
          </div>
        ) : included != null ? (
          <span className="t-meta" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>City total
            <InfoTip label="About the city total">The sum of {included} establishments with enough recent history to forecast.</InfoTip></span>
        ) : null}
        {(est || pickOne) && <div className="ws-pick fld">
          <label className="fld__label" htmlFor="fc-search">Establishment <span className="t-meta">search, or click a marker on the map</span></label>
          <span className="search-input" style={{ width: "100%" }}>
            <Search size={14} aria-hidden />
            <input id="fc-search" className="ws-input" style={{ width: "100%" }} autoComplete="off"
              placeholder="Name, code or barangay" value={q}
              onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && matches[0]) pick(matches[0].id); if (e.key === "Escape") setQ(""); }} />
          </span>
          {matches.length > 0 && (
            <ul className="ws-pop ws-pick__list lc-list" role="listbox" aria-label="Matching establishments" style={{ padding: 6 }}>
              {matches.map(e => {
                const h = hotspots.data?.find(x => x.establishment_id === e.id);
                return (
                  <li key={e.id} role="option" aria-selected={e.id === selectedId}>
                    <ListCard name={e.name} id={e.wco_code} type={e.type} query={q} selected={e.id === selectedId} onClick={() => pick(e.id)}
                      title={`${e.name} · ${e.barangay ?? "—"}`}
                      value={h ? fmt(h.avg_liters, 1) : undefined} unit={h ? "L/week" : undefined}
                      status={h ? undefined : "No records"} statusColor="var(--atlas-ink-soft)"
                      viz={h ? <WcoBar value={h.avg_liters} max={cityMax} potential={potentialFromGi(h.category)} unit="L/week" width={64} /> : undefined} />
                  </li>
                );
              })}
            </ul>
          )}
        </div>}
        <div className="fld">
          <span className="fld__label">Forecast period
            <InfoTip label="About the forecast period">The forecast covers up to {MAX_WEEKS} weeks after the last recorded week (the model&apos;s horizon). Shorter periods show the first weeks of the same forecast.</InfoTip>
          </span>
          <SegmentedControl label="Forecast period" size="sm" value={String(weeks)} onChange={v => setWeeks(Number(v))}
            options={PERIODS.map(w => ({ id: String(w), label: w === 1 ? "Next week" : `${w} weeks` }))} />
        </div>
      </div>
    </GroupBox>
  );

  // ── Results ───────────────────────────────────────────────────────────────
  const results = (
    <GroupBox variant="raised" label={<>Results · {targetLabel}
      {history && history.length > 0 && (
        <InfoTip label="About the chart">
          Recorded weeks (solid, last {history.length}) and the forecast (dashed, {forecast?.length ?? 0} weeks){origin && <>, starting after the week of {origin}</>}.
          {!est && " The city forecast sums establishments with enough recent history; others are skipped."}
          {" "}Recorded values are the synthetic dataset (modeled); forecasts come from the LSTM model.{est && stat ? ` Estimated WCO of this establishment (mean of all records): ${fmtLWeek(stat.avg_liters)} L/week.` : ""}
        </InfoTip>
      )}</>}
      actions={<span style={{ display: "flex", gap: 4 }}><ProvenanceChip kind="modeled" /><ProvenanceChip kind="forecast" /></span>}>
      <div style={{ display: "grid", gap: 12 }}>
        {histError ? <ErrorState message={histError} onRetry={est ? oneHist.reload : cityHist.reload} />
          : !history ? <LoadingState label="Loading recorded weeks" />
          : est && !history.length ? (
            <EmptyState title="No weekly records">This establishment has no WCO records, so there is nothing to forecast from.</EmptyState>
          ) : (
            <>
              {summary && (
                <div className="stat-grid stat-grid--3">
                  <StatTile label="Next week" value={fmtLWeek(summary.next.value)} unit="L/week" meta={<>week of <b>{fmtDay(summary.next.week)}</b></>} />
                  <StatTile emph label={`${forecast!.length}-week total`} value={fmtLTotal(summary.total)} unit="L" meta={<>mean <b>{fmtLWeek(summary.mean)}</b> L/week</>} />
                  <StatTile label="Change vs recorded" value={summary.change == null ? "—" : `${summary.change >= 0 ? "+" : "−"}${fmtPct(Math.abs(summary.change))}`} unit="%"
                    meta={summary.recentMean != null ? <>vs <b>{fmtLWeek(summary.recentMean)}</b> L/week, last {summary.recentN} weeks</> : undefined} />
                </div>
              )}
              <ForecastSeries history={history} forecast={forecast ?? []} origin={origin} />
              {fcLoading && <LoadingState label="Generating forecast" rows={1} />}
              {fcError && <ErrorState title="Forecast unavailable" message={fcError} onRetry={est ? oneFc.reload : cityFc.reload} />}
              {est && oneFc.data?.warnings.map(w => <div key={w} className="t-meta">{w}</div>)}
              <div>
                <Button size="sm" variant="ghost" aria-expanded={showTable} onClick={() => setShowTable(v => !v)}>
                  {showTable ? "Hide values" : "Show values as table"}
                </Button>
              </div>
              {showTable && (
                <table className="ws-metrics" aria-label="Weekly values">
                  <thead><tr><MTh label="Week" align="left" /><MTh label="Recorded" unit="L/week" /><MTh label="Forecast" unit="L/week" /></tr></thead>
                  <tbody>
                    {history.map(p => <tr key={`h${p.week}`}><td>{fmtDate(p.week)}</td><td>{fmtLWeek(p.value)}</td><td>—</td></tr>)}
                    {/* Forecast rows are set apart: a labelled divider row, then an amber tint (the forecast colour on every chart). */}
                    {(forecast ?? []).length > 0 && <tr className="ws-metrics__divider"><th colSpan={3} scope="rowgroup">Forecast <ProvenanceChip kind="forecast" /></th></tr>}
                    {(forecast ?? []).map(p => <tr key={`f${p.week}`} className="ws-metrics__fc"><td>{fmtDate(p.week)}</td><td>—</td><td>{fmtLWeek(p.value)}</td></tr>)}
                  </tbody>
                </table>
              )}
            </>
          )}
      </div>
    </GroupBox>
  );

  // ── Model performance ─────────────────────────────────────────────────────
  const performance = (
    <GroupBox label="Model performance" variant="flat"
      actions={canTrain ? (
        <Button size="sm" icon={RefreshCw} loading={training || s?.status === "training"} disabled={s?.status === "training"} onClick={() => void retrain()}>
          {retrainLabel(s?.status)}
        </Button>
      ) : <InfoTip label="About retraining">Retraining is available to administrators and researchers.</InfoTip>}>
      {status.error ? <ErrorState message={status.error} onRetry={status.reload} />
        : !s ? <LoadingState label="Loading model status" rows={2} />
        : (
          <div style={{ display: "grid", gap: 16 }}>
            <dl className="kv" style={{ margin: 0 }}>
              <dt>Status</dt><dd>{STATUS_TEXT[s.status]}{s.status === "pending" && s.pending_job ? ` (${s.pending_job.change_count} change${s.pending_job.change_count !== 1 ? "s" : ""})` : ""}</dd>
              <dt>Active model{s.active_model?.note && <InfoTip label="About the active model">{s.active_model.note}</InfoTip>}</dt><dd className="atlas-mono">{s.active_model?.version ?? "None"}</dd>
              {s.active_model?.trained_at && <><dt>Trained</dt><dd>{fmtDateTime(s.active_model.trained_at)}</dd></>}
              {s.active_model?.data_cutoff_date && <><dt>Data through</dt><dd>{fmtDate(s.active_model.data_cutoff_date)}</dd></>}
            </dl>
            {canTrain && <p className="t-meta" style={{ margin: 0 }}>{RETRAIN_NOTE}</p>}
            {s.status === "failed" && s.error && <div className="fld__err fld__err--box" role="alert">{s.error}{s.model_version ? ` The previous model ${s.model_version} is still active.` : ""}</div>}
            {ev ? (
              <>
                <div style={{ display: "grid", gap: 6 }}>
                  <span className="t-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>Held-out test, 1 week ahead
                    <InfoTip label="About the evaluation">Errors on weeks never seen in training, in litres per establishment-week{ev.test_samples ? ` (${ev.test_samples} test weeks)` : ""}.</InfoTip>
                  </span>
                  <table className="ws-metrics" aria-label="Held-out evaluation of the active model, one week ahead">
                    <thead><tr><MTh label="Model" align="left" /><MTh label="MAE" unit="L" /><MTh label="RMSE" unit="L" /><MTh label="R²" /></tr></thead>
                    <tbody>
                      <MetricRow label="LSTM" m={ev.one_step?.model ?? ev} hi />
                      <MetricRow label="Naive (last week)" m={ev.one_step?.naive_last_week} />
                    </tbody>
                  </table>
                </div>
                <BacktestPanel multi={ev.multi_step} />
              </>
            ) : <div className="t-meta">No held-out evaluation is stored for this model.</div>}
          </div>
        )}
    </GroupBox>
  );

  return (
    <>
      {(layers.find(l => l.id === "establishments")?.visible ?? true) && (
        <EstablishmentMarkers points={markerPoints} total={ests.data?.length ?? 0} activeId={selectedId} onPick={pick} fitKey="forecasting" fitOnMount />
      )}
      <DocPanel mode="wide" label="Forecasting">
        <div className="est-page fc-page">
          <PageHeader title="Forecasting" context={`${weeks}-week forecast · ${targetLabel}`}
            primary={fcAt && !fcError && !fcLoading ? (
              <span className="fc-fresh">
                <span className="t-meta">Up to date · generated {fmtTime(fcAt)}</span>
                <Button size="sm" variant="ghost" icon={RefreshCw} onClick={generate}>Regenerate</Button>
              </span>
            ) : <Button variant="primary" icon={Sparkles} onClick={generate} disabled={est != null && !withRecords.has(est.id)}>Generate forecast</Button>} />
          {configuration}
          {results}
          {/* Biodiesel potential: one establishment only, fed by the forecast already on screen. */}
          {est && forecast && forecast.length > 0 && !fcError && (
            <BiodieselEstimator establishmentName={est.name} type={est.type} points={forecast} />
          )}
          {performance}
        </div>
      </DocPanel>
    </>
  );
}

function MetricRow({ label, m, hi }: { label: string; m?: Metric; hi?: boolean }) {
  if (!m) return null;
  return (
    <tr data-hi={hi}>
      <td>{label}</td><td>{fmt(m.mae, 2)}</td><td>{fmt(m.rmse, 2)}</td><td>{fmt(m.r2, 3)}</td>
    </tr>
  );
}
