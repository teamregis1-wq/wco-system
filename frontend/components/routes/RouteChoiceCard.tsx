"use client";

/**
 * Route to the selected establishment: Fastest vs Shortest.
 *
 * Shows both options as a choice ("Fastest: 8 min · 3.1 km" / "Shortest:
 * 10 min · 2.6 km") and hands the chosen route to live navigation via
 * `onStartNavigation`. The lines themselves are drawn on the shared workspace
 * map (routeLinesFor / connectorsFor), Fastest solid and Shortest dashed, the
 * chosen one bold. If both are the same path, one route "Fastest & shortest".
 */
import { Minus, Navigation, Plus, X } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { InfoTip } from "@/components/ui/InfoTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/States";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import {
  ROUTE_STYLE, toLatLngs,
  type CollectorRankingResult, type MapRouteLine, type NavigationIntent,
  type PointToPointRoutesResponse, type RouteChoice, type RouteOptionOut,
} from "@/lib/routing/collector-types";

/** Lines to draw for a route response: one per option, the chosen one emphasised. */
export function routeLinesFor(data: PointToPointRoutesResponse | null, choice: RouteChoice): MapRouteLine[] {
  if (!data || data.routing_source !== "osrm") return [];
  const { fastest } = data.routes;
  if (data.identical && fastest) {
    return [{ id: "both", positions: toLatLngs(fastest.geometry), color: ROUTE_STYLE.fastest.color,
              emphasis: "primary", label: "Fastest & shortest" }];
  }
  const lines: MapRouteLine[] = [];
  (["fastest", "shortest"] as RouteChoice[]).forEach(k => {
    const opt = data.routes[k];
    if (!opt) return;
    lines.push({ id: k, positions: toLatLngs(opt.geometry), color: ROUTE_STYLE[k].color,
                 dashed: ROUTE_STYLE[k].dashed, emphasis: k === choice ? "primary" : "secondary",
                 label: `${ROUTE_STYLE[k].label}: ${formatMinutes(opt.duration_min)} · ${opt.distance_km.toFixed(1)} km` });
  });
  return lines;
}

/** Dashed pin ↔ road connectors as Leaflet [lat, lng] pairs. */
export function connectorsFor(data: PointToPointRoutesResponse | null): [number, number][][] {
  if (!data || data.routing_source !== "osrm") return [];
  return [data.connectors.origin, data.connectors.destination]
    .filter((c): c is NonNullable<typeof c> => !!c).map(toLatLngs);
}

/** The option the user is looking at (identical → the single shared route). */
export function chosenRoute(data: PointToPointRoutesResponse | null, choice: RouteChoice): RouteOptionOut | null {
  if (!data || data.routing_source !== "osrm") return null;
  if (data.identical) return data.routes.fastest ?? data.routes.shortest ?? null;
  return data.routes[choice] ?? data.routes.fastest ?? data.routes.shortest ?? null;
}

interface Props {
  establishment: CollectorRankingResult;
  origin: { lat: number; lng: number };
  data: PointToPointRoutesResponse | null;
  loading: boolean;
  error: string | null;
  choice: RouteChoice;
  onChoose: (c: RouteChoice) => void;
  onRetry: () => void;
  onClose: () => void;
  inTrip: boolean;
  onToggleTrip: () => void;
  onStartNavigation: (intent: NavigationIntent) => void;
}

export default function RouteChoiceCard({
  establishment: e, origin, data, loading, error, choice, onChoose, onRetry, onClose,
  inTrip, onToggleTrip, onStartNavigation,
}: Props) {
  const ok = data?.routing_source === "osrm";
  const route = chosenRoute(data, choice);
  const effectiveChoice: RouteChoice = data?.identical ? "fastest" : choice;

  function start() {
    if (!route) return;
    onStartNavigation({
      origin, choice: effectiveChoice, route,
      destination: { establishment_id: e.establishment_id, name: e.name, lat: e.lat, lng: e.lng },
    });
  }

  return (
    <section className="atlas-card" style={{ padding: 12, display: "grid", gap: 10 }} aria-label={`Route to ${e.name}`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <SectionLabel>Route to #{e.rank}</SectionLabel>
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</div>
          <div className="t-meta">
            <span className="atlas-mono">{fmt(e.wco_liters, 1)}</span> L/week · {e.barangay ?? "—"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <Button size="sm" icon={inTrip ? Minus : Plus} onClick={onToggleTrip}>{inTrip ? "Remove from trip" : "Add to trip"}</Button>
          <IconButton size="sm" icon={X} label="Close route" onClick={onClose} />
        </div>
      </div>

      {loading && <div aria-live="polite" style={{ display: "grid", gap: 6 }}><Skeleton height={40} /><Skeleton height={40} /></div>}

      {!loading && (error || (data && !ok)) && (
        <ErrorState title="No road route" onRetry={onRetry}
          message={error ?? "Road routing is unavailable right now. Nothing is drawn rather than a misleading straight line."} />
      )}

      {ok && data && (
        <>
          <div role="radiogroup" aria-label="Route choice" style={{ display: "grid", gap: 4 }}>
            {data.identical && data.routes.fastest ? (
              <OptionRow k="fastest" label="Fastest & shortest" opt={data.routes.fastest} active single onClick={() => onChoose("fastest")} />
            ) : (
              (["fastest", "shortest"] as RouteChoice[]).map(k => data.routes[k] && (
                <OptionRow key={k} k={k} label={ROUTE_STYLE[k].label} opt={data.routes[k]!}
                  active={choice === k} onClick={() => onChoose(k)} />
              ))
            )}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <ProvenanceChip kind="road" />
            {data.shortest_method === "approximate" && !data.identical && (
              <InfoTip label="About the shortest route">
                Shortest is the shortest of the routing server&apos;s alternatives, not guaranteed to be the shortest possible path.
              </InfoTip>
            )}
          </div>
          {data.warnings.map(w => <div key={w} className="t-meta" role="note">{w}</div>)}

          <Button variant="primary" icon={Navigation} onClick={start} disabled={!route}>
            Start navigation{route ? ` · ${data.identical ? "Fastest & shortest" : ROUTE_STYLE[effectiveChoice].label}` : ""}
          </Button>
        </>
      )}
    </section>
  );
}

function OptionRow({ k, label, opt, active, single, onClick }: {
  k: RouteChoice; label: string; opt: RouteOptionOut; active: boolean; single?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={active} className="ws-option" onClick={onClick}>
      <span className="ws-option__swatch" data-dashed={ROUTE_STYLE[k].dashed && !single} aria-hidden
        style={{ borderColor: ROUTE_STYLE[k].color }} />
      <span style={{ flex: 1, fontWeight: 600 }}>{label}</span>
      <span className="atlas-mono">{formatMinutes(opt.duration_min)} · {opt.distance_km.toFixed(1)} km</span>
    </button>
  );
}
