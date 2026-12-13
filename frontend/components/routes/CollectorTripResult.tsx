"use client";

/**
 * A built Collector Finder trip: summary, stop order and leftovers. The tour
 * itself is drawn on the shared workspace map by the Routes module.
 */
import { Check, FileDown, Navigation, Save, X } from "lucide-react";
import { WCO_BASIS_LABEL, type CollectionRouteResponse, type WcoBasis } from "@/lib/routing/collector-types";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import { Button, IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { SectionLabel } from "@/components/ui/Readout";
import { StatTile } from "@/components/ui/GroupBox";
import StopTable from "@/components/routes/StopTable";
import { fmtKm, fmtLWeek } from "@/lib/format";
import { InfoTip } from "@/components/ui/InfoTip";

interface Props {
  trip: CollectionRouteResponse;
  canSave: boolean;
  saving: boolean;
  savedId: number | null;
  onSave: () => void;
  onExport: () => void;
  onClose: () => void;
  /** Start leg-by-leg live navigation through the stops. */
  onNavigate: () => void;
}

export default function CollectorTripResult({ trip, canSave, saving, savedId, onSave, onExport, onClose, onNavigate }: Props) {
  const basisLabel = trip.wco_basis === "all_time_average"
    ? "All-time average" : WCO_BASIS_LABEL[trip.wco_basis as WcoBasis];
  const road = trip.stops.every(s => s.leg_distance_basis === "road");

  return (
    <section className="s-raised" style={{ padding: 16, borderRadius: "var(--atlas-r-panel)", display: "grid", gap: 12 }} aria-label="Collection trip">
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <span className="t-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Collection trip
          <InfoTip label="About this trip">
            From {trip.depot_name} and back. Stop volumes: {basisLabel} (estimated weekly generation, not collected volume)
            {trip.vehicle_capacity_liters != null ? `; vehicle capacity ${trip.vehicle_capacity_liters} L` : ""}
            {trip.capacity_used_pct != null ? ` (${trip.capacity_used_pct}% used)` : ""}. Distances: {road ? "road (OSRM)" : "partly straight-line"}.
            Times assume an average speed. Order: {trip.algorithm}.
          </InfoTip>
        </span>        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {canSave && (
            <Button size="sm" icon={savedId != null ? Check : Save} loading={saving} disabled={savedId != null} onClick={onSave}>
              {savedId != null ? "Saved" : "Save trip"}
            </Button>
          )}
          <Button size="sm" icon={FileDown} onClick={onExport}>CSV</Button>
          <IconButton size="sm" icon={X} label="Close trip" onClick={onClose} />
        </div>
      </div>

      <div className="stat-grid stat-grid--4">
        <StatTile variant="flat" label="Stops" value={trip.total_establishments} />
        <StatTile variant="flat" label="Distance" value={fmtKm(trip.total_distance_km)} unit="km" chip={<ProvenanceChip kind={road ? "road" : "straight"} />} />
        <StatTile variant="flat" label="Time" value={formatMinutes(trip.estimated_duration_min)} />
        <StatTile variant="flat" emph label="Est. potential" value={fmtLWeek(trip.total_wco_liters)} unit="L/week" />
      </div>
      {trip.warnings.map(w => <div key={w} className="t-meta" role="note">{w}</div>)}

      {trip.stops.length > 0 && (
        <Button icon={Navigation} onClick={onNavigate}>
          Start trip navigation · {trip.stops.length} stop{trip.stops.length > 1 ? "s" : ""}
        </Button>
      )}

      <StopTable stops={trip.stops} depotName={trip.depot_name} totalKm={trip.total_distance_km} withVolumes />

      {trip.unassigned.length > 0 && (
        <div>
          <SectionLabel>Left for another trip ({trip.unassigned.length})</SectionLabel>
          {trip.unassigned.map(u => (
            <div key={u.establishment_id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderBottom: "1px solid var(--atlas-line)" }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name}</span>
              <span className="atlas-soft" style={{ whiteSpace: "nowrap" }}><span className="atlas-mono">{fmtLWeek(u.wco_liters)}</span> L/week · {u.reason}</span>
            </div>
          ))}
        </div>
      )}

    </section>
  );
}
