"use client";

/**
 * Stop order of a planned route (Update 6), shared by the Multi-stop planner and Collector trips:
 *   # · Establishment (name, ID, barangay) · Leg (km) · Total (km) · [Est. WCO (L/week)] · [Load (L/week)]
 * One number format per quantity (lib/format.ts); the return leg is stated under the table.
 */
import { fmtKm, fmtLWeek } from "@/lib/format";
import { DataTable, NameCell, type Column } from "@/components/ui/DataTable";

export interface StopRow {
  stop_number: number; establishment_id: number; name: string; wco_code?: string; barangay: string | null;
  leg_distance_km: number; cumulative_distance_km: number;
  wco_liters?: number | null; avg_liters?: number | null; cumulative_liters?: number | null;
}

export default function StopTable({ stops, depotName, totalKm, withVolumes = false }: {
  stops: StopRow[]; depotName: string; totalKm: number; withVolumes?: boolean;
}) {
  const columns: Column<StopRow>[] = [
    { key: "n", header: "#", width: 52, align: "center", render: s => <span className="atlas-mono">{s.stop_number}</span> },
    { key: "name", header: "Establishment", minWidth: 200,
      render: s => <NameCell name={s.name} id={s.wco_code || undefined} meta={s.barangay && !s.name.includes(s.barangay) ? s.barangay : undefined} /> },
    { key: "leg", header: "Leg", unit: "km", numeric: true, width: 88, render: s => fmtKm(s.leg_distance_km) },
    { key: "total", header: "Total", unit: "km", numeric: true, width: 88, render: s => fmtKm(s.cumulative_distance_km) },
    ...(withVolumes ? [
      { key: "wco", header: "Est. WCO", unit: "L/week", numeric: true, width: 104, render: (s: StopRow) => fmtLWeek(s.wco_liters ?? s.avg_liters) },
      { key: "load", header: "Load", unit: "L/week", numeric: true, width: 96, render: (s: StopRow) => fmtLWeek(s.cumulative_liters) },
    ] as Column<StopRow>[] : []),
  ];
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <DataTable caption="Planned stop order" columns={columns} rows={stops} rowId={s => `${s.stop_number}-${s.establishment_id}`} columnsMenu={false} />
      <div className="t-meta" style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0 16px" }}>
        <span>Return to {depotName}</span>
        <span><span className="atlas-mono">{fmtKm(totalKm)}</span> km total</span>
      </div>
    </div>
  );
}
