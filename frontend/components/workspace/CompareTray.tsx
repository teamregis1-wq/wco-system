"use client";

/**
 * Compare tray (bottom of the workspace): 2–4 establishments side by side, one
 * box each — class mark + name, mean WCO with its bar vs the city max (MODELED),
 * next-week LSTM forecast (FORECAST), potential meter (Gi*) and straight-line
 * distance to each of the others (STRAIGHT).
 * Pinned from the Inspector, search (Shift+Enter or "+"), the area summary or
 * a multi-selection. Frontend only: uses data already loaded.
 */
import { useEffect, useMemo } from "react";
import { ClassMark, PotentialMeter, WcoBar, potentialFromGi } from "@/components/ui/MiniViz";
import { InfoTip } from "@/components/ui/InfoTip";
import { useVolumeUnit } from "@/lib/prefs";
import { usePathname, useRouter } from "next/navigation";
import { moduleForPath } from "@/lib/ui/workspace-modules";
import { Crosshair, X } from "lucide-react";
import { useApiData } from "@/lib/data";
import type { ForecastPoint } from "@/lib/api";
import { formatMeters } from "@/lib/map/geo-tools";
import { haversineM } from "@/lib/routing/nav-geo";
import { classLabel } from "@/lib/ui/tokens";
import { IconButton } from "@/components/ui/Button";
import { ProvenanceChip } from "@/components/ui/Chip";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { COMPARE_MAX, useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useExplorerData, type ExplorerPoint } from "@/components/workspace/explorer/useExplorerData";

const TRAY_H = 196;

type Other = { id: number; p: ExplorerPoint; index: number; name: string };

function Card({ p, others, index }: { p: ExplorerPoint; others: Other[]; index: number }) {
  const { removeCompare, select, flyTo } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  // Document modules (Data, Settings, Admin) cover the map: show it in the GIS Explorer instead.
  const show = () => {
    if (!moduleForPath(pathname)?.workspace) router.push("/explorer");
    select(p.id); flyTo(p.latitude, p.longitude, 17);
  };
  const u = useVolumeUnit();
  const { points } = useExplorerData();
  const cityMax = useMemo(() => Math.max(0, ...points.map(x => x.stats?.avg_liters ?? 0)), [points]);
  const fc = useApiData<{ points: ForecastPoint[] }>(p.stats ? `/forecast/${p.id}` : null);
  const next = fc.data?.points?.[0];

  return (
    <article className="ws-compare__card box" aria-label={`Compared establishment ${index + 1}: ${p.name}`}>
      <header style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <ClassMark type={p.type} />
        <div className="t-item trunc" style={{ flex: 1 }} title={`${p.name} · ${classLabel[p.type] ?? p.type} · ${p.barangay ?? "—"}`}>
          <span className="t-mono-sm atlas-soft">#{index + 1}</span> {p.name}
        </div>
        <IconButton size="sm" icon={Crosshair} label={`Show ${p.name} on the map`} onClick={show} />
        <IconButton size="sm" icon={X} label={`Remove ${p.name} from compare`} onClick={() => removeCompare(p.id)} />
      </header>
      <dl className="kv ws-compare__kv">
        <dt>Mean</dt>
        <dd>{p.stats ? <>
          <WcoBar value={p.stats.avg_liters * u.factor} max={cityMax * u.factor} potential={potentialFromGi(p.stats.category)} unit={u.short} width={48} />
          <span className="atlas-mono">{fmt(p.stats.avg_liters * u.factor, 1)}</span><span className="t-unit">{u.short}</span></> : "no records"}</dd>
        <dt>Next week <ProvenanceChip kind="forecast" /></dt>
        <dd title={fc.error ?? undefined}>
          {!p.stats ? "—" : fc.loading ? <Skeleton width={60} height={10} />
            : next ? <><span className="atlas-mono">{fmt(next.predicted_liters, 1)}</span><span className="t-unit">L</span></> : "unavailable"}
        </dd>
        <dt>Potential</dt>
        <dd>{p.stats ? <PotentialMeter potential={potentialFromGi(p.stats.category)} detail={`Gi* z ${fmt(p.stats.gi_star_z, 2)}`} /> : "—"}</dd>
        {others.length > 0 && <>
          <dt>To others <ProvenanceChip kind="straight" /></dt>
          <dd className="t-mono-sm" style={{ fontWeight: 500 }}>
            {others.map((o, i) => (
              <span key={o.id} title={o.name}>{i > 0 && " · "}#{o.index + 1} {formatMeters(haversineM({ lat: p.latitude, lng: p.longitude }, { lat: o.p.latitude, lng: o.p.longitude }))}</span>
            ))}
          </dd>
        </>}
      </dl>
    </article>
  );
}

export default function CompareTray() {
  const { compare, setCompare } = useWorkspace();
  const { points } = useExplorerData();
  const items = compare.map(id => points.find(p => p.id === id)).filter((p): p is ExplorerPoint => !!p);
  const open = compare.length > 0;

  // Floating panels and the tool dock keep clear of the tray.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--atlas-tray-h", open ? `${TRAY_H}px` : "0px");
    window.dispatchEvent(new Event("resize"));      // floating panels re-clamp to the new safe area
    return () => { root.style.setProperty("--atlas-tray-h", "0px"); window.dispatchEvent(new Event("resize")); };
  }, [open]);

  if (!open) return null;
  return (
    <section className="atlas ws-compare" aria-label="Compare establishments" style={{ height: TRAY_H }}>
      <div className="ws-compare__head">
        <SectionLabel>Compare · {items.length} of {COMPARE_MAX}</SectionLabel>
        <InfoTip label="About compare">Pin establishments with the ☆ in the Inspector, list cards or search (Shift+Enter). Up to {COMPARE_MAX}.</InfoTip>
        <span style={{ flex: 1 }} />
        <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost" onClick={() => setCompare([])}>Clear all</button>
      </div>
      <div className="ws-compare__row">
        {!points.length ? <Skeleton height={100} /> : items.map((p, i) => (
          <Card key={p.id} p={p} index={i}
            others={items.map((o, j) => ({ id: o.id, p: o, index: j, name: o.name })).filter(o => o.id !== p.id)} />
        ))}
      </div>
    </section>
  );
}
