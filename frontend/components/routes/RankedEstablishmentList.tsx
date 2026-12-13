"use client";

/**
 * Ranked Collector Finder results (Update 6): the shared DataTable with a fixed column spec.
 *   # · Establishment (name ≤ 2 lines, ID + type dot, one flag indicator) · Est. WCO (L/week) ·
 *   Distance (km) · ETA (min) · Efficiency (L/week·km⁻¹) · Score · Trip
 * Rank order comes from the server (no client sorting). At most 6 columns by default: Efficiency
 * and the time-or-distance column that is not the ranking metric are behind the Columns menu
 * (rankColumnsFor). Flags: one small indicator per row with a tooltip; a flag shared by EVERY
 * row is shown once above the table instead.
 */
import { useMemo } from "react";
import { FLAG_META, type CollectorRankingResult, type CostMetric } from "@/lib/routing/collector-types";
import { classColor } from "@/lib/ui/tokens";
import { fmtEff, fmtKm, fmtLWeek, fmtMin, fmtScore } from "@/lib/format";
import type { ColumnChoice } from "@/components/ui/ColumnsMenu";
import { BarNumber, DataTable, NameCell, StatusDot, type Column } from "@/components/ui/DataTable";
import { InfoTip } from "@/components/ui/InfoTip";

/** Switchable columns (rank, name and the trip checkbox are always shown). */
export function rankColumnsFor(metric: CostMetric): ColumnChoice[] {
  return [
    { key: "wco", label: "Est. WCO (L/week)" },
    { key: "km", label: "Distance (km)", defaultHidden: metric === "duration" },
    { key: "eta", label: "ETA (min)", defaultHidden: metric !== "duration" },
    { key: "lpk", label: "Efficiency (L/week per km)", defaultHidden: true },
    { key: "score", label: "Score" },
  ];
}

export { fmtDuration as formatMinutes } from "@/lib/format";

interface Props {
  /** Visible switchable columns (see rankColumnsFor); all when omitted. */
  visible?: Set<string>;
  results: CollectorRankingResult[];
  costMetric: CostMetric;
  selectedId: number | null;
  checkedIds: Set<number>;
  onSelect: (id: number) => void;
  onToggle: (id: number) => void;
}

export default function RankedEstablishmentList({
  results, costMetric, selectedId, checkedIds, onSelect, onToggle, visible,
}: Props) {
  const on = (k: string) => !visible || visible.has(k);
  // Flags every row shares are stated once, above the table.
  const shared = useMemo(() => {
    if (!results.length) return [] as CollectorRankingResult["flags"];
    return results[0].flags.filter(f => results.every(r => r.flags.includes(f)));
  }, [results]);
  const maxScore = 1;

  const columns: Column<CollectorRankingResult>[] = [
    { key: "rank", header: "#", width: 52, align: "center",
      render: r => <span className="wco-rank-badge" data-state={r.establishment_id === selectedId ? "selected" : checkedIds.has(r.establishment_id) ? "trip" : undefined}>{r.rank}</span> },
    { key: "name", header: "Establishment", minWidth: 200,
      render: r => {
        const own = r.flags.filter(f => !shared.includes(f)).map(f => FLAG_META[f]).filter(Boolean);
        return <NameCell name={r.name} id={r.wco_code} dotColor={classColor[r.type] ?? "var(--atlas-muted)"}
          status={own.length ? <StatusDot color={own[0]!.color} label={own.map(m => `${m!.label}: ${m!.title}`).join(" · ")} /> : undefined} />;
      } },
    ...(on("wco") ? [{ key: "wco", header: "Est. WCO", unit: "L/week", numeric: true, width: 112,
      render: (r: CollectorRankingResult) => <strong>{fmtLWeek(r.wco_liters)}</strong> } as Column<CollectorRankingResult>] : []),
    ...(on("km") ? [{ key: "km", header: "Distance", unit: "km", numeric: true, width: 96, emphasis: costMetric === "distance",
      render: (r: CollectorRankingResult) => fmtKm(r.road_distance_km) } as Column<CollectorRankingResult>] : []),
    ...(on("eta") ? [{ key: "eta", header: "ETA", unit: "min", numeric: true, width: 80, emphasis: costMetric === "duration",
      render: (r: CollectorRankingResult) => fmtMin(r.road_duration_min) } as Column<CollectorRankingResult>] : []),
    ...(on("lpk") ? [{ key: "lpk", header: "Efficiency", unit: "L/week·km⁻¹", numeric: true, width: 112,
      render: (r: CollectorRankingResult) => fmtEff(r.liters_per_km) } as Column<CollectorRankingResult>] : []),
    ...(on("score") ? [{ key: "score", header: "Score", numeric: true, width: 112,
      render: (r: CollectorRankingResult) => (
        <span title={`Composite ${fmtScore(r.composite_score)} = volume ${fmtScore(r.volume_score)} & proximity ${fmtScore(r.proximity_score)}`}>
          <BarNumber value={r.composite_score} max={maxScore} text={fmtScore(r.composite_score)} />
        </span>) } as Column<CollectorRankingResult>] : []),
    { key: "trip", header: "Trip", width: 64, align: "center",
      render: r => <input type="checkbox" checked={checkedIds.has(r.establishment_id)} onChange={() => onToggle(r.establishment_id)}
        aria-label={`Add ${r.name} to trip`} style={{ accentColor: "var(--atlas-emerald)", width: 18, height: 18 }} /> },
  ];

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {shared.length > 0 && (
        <div className="table-notice" role="note">
          {shared.map(f => FLAG_META[f]).filter(Boolean).map(m => (
            <span key={m!.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="statusdot" style={{ background: m!.color }} aria-hidden />All rows: {m!.label}
              <InfoTip label={`About ${m!.label}`}>{m!.title}</InfoTip>
            </span>
          ))}
        </div>
      )}
      <DataTable caption="Ranked establishments" columns={columns} rows={results} rowId={r => r.establishment_id}
        columnsMenu={false} activeId={selectedId} onRowClick={r => onSelect(r.establishment_id)} />
    </div>
  );
}
