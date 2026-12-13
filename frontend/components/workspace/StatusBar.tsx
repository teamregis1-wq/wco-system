"use client";

/**
 * Bottom status bar (desktop-GIS style). Every value is live:
 * cursor lat/lng · zoom · scale · establishments in view / filtered / total ·
 * active layers · data freshness (latest WCO record, /wco/summary) ·
 * API health (existing GET /health) · road routing (last routing response).
 */
import { useCursor, useMapView, useApiHealth, useRoutingHealth, scaleDenominator } from "@/lib/map/map-stores";
import { useWcoSummary } from "@/lib/data";
import { fmt } from "@/components/ui/Readout";
import { fmtDate } from "@/lib/format";
import { Tooltip } from "@/components/ui/Tooltip";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

function ago(t: number | null): string {
  if (!t) return "not checked yet";
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
}

function niceScale(n: number): string {
  const steps = [500, 1000, 2000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];
  const s = steps.find(x => x >= n * 0.85) ?? n;
  return `1:${s.toLocaleString("en-US")}`;
}

export default function StatusBar() {
  const cursor = useCursor();
  const view = useMapView();
  const { counts, layers } = useWorkspace();
  const { data: wco } = useWcoSummary();
  const api = useApiHealth();
  const routing = useRoutingHealth();
  const activeLayers = layers.filter(l => l.visible).length;

  const apiDot = api.state === "ok" ? "ok" : api.state === "down" ? "bad" : "idle";
  const routeDot = routing.state === "road" ? "ok" : routing.state === "estimated" ? "warn"
                 : routing.state === "unavailable" ? "bad" : "idle";
  // The state is written out, not carried by the dot's colour alone.
  const apiWord = api.state === "ok" ? "ok" : api.state === "down" ? "down" : "checking";
  const routeWord = routing.state === "road" ? "road" : routing.state === "estimated" ? "estimated"
                  : routing.state === "unavailable" ? "failed" : "idle";

  return (
    <footer className="atlas ws-status" aria-label="Map and system status">
      <span className="ws-status__cell ws-status__coords atlas-mono" aria-live="off" title="Cursor position (WGS 84)">
        {cursor ? `${cursor.lat.toFixed(5)}, ${cursor.lng.toFixed(5)}` : "—, —"}
      </span>
      <span className="ws-status__cell atlas-mono" title="Zoom level">z {view ? view.zoom : "—"}</span>
      <span className="ws-status__cell atlas-mono ws-status__hide-sm"
        title="Approximate map scale at the centre of the view (96 dpi screen)">
        {view ? niceScale(scaleDenominator(view.metersPerPixel)) : "—"}
      </span>
      {counts && (
        <span className="ws-status__cell" title="Establishments in the current view / matching filters / all active">
          <span className="atlas-mono">{fmt(counts.inView)}</span> in view
          {counts.filtered !== counts.total && <> · <span className="atlas-mono">{fmt(counts.filtered)}</span> filtered</>}
          {" "}of <span className="atlas-mono">{fmt(counts.total)}</span>
        </span>
      )}
      {layers.length > 0 && (
        <span className="ws-status__cell ws-status__hide-sm">
          <span className="atlas-mono">{activeLayers}</span> of {layers.length} layers
        </span>
      )}
      <span className="ws-status__spacer" />
      <span className="ws-status__cell ws-status__hide-sm" title="Date of the most recent WCO record (/wco/summary)">
        Records as of {fmtDate(wco?.last_updated)}
      </span>
      <Tooltip content={`API ${api.state === "ok" ? "reachable" : api.state === "down" ? `unreachable (${api.detail})` : "not checked yet"} · checked ${ago(api.checkedAt)}`} side="top">
        <span className="ws-status__cell" tabIndex={0} aria-label={`API ${apiWord}`}>
          <span className="ws-dot" data-state={apiDot} aria-hidden /> API <span className="ws-status__state">{apiWord}</span>
        </span>
      </Tooltip>
      <Tooltip side="top" content={routing.state === "unknown"
        ? "Road routing: no route requested yet in this session. A route loaded from history keeps the distances it was saved with."
        : `Road routing: last response ${routing.state === "road" ? "used OSRM road distances"
            : routing.state === "estimated" ? "used straight-line or estimated distances for some or all legs"
            : "failed, so no route was computed"} (${ago(routing.at)})`}>
        <span className="ws-status__cell" tabIndex={0} aria-label={`Routing ${routeWord}`}>
          <span className="ws-dot" data-state={routeDot} aria-hidden /> Routing <span className="ws-status__state">{routeWord}</span>
        </span>
      </Tooltip>
    </footer>
  );
}
