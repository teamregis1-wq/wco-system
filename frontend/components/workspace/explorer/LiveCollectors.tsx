"use client";

/**
 * "Live collectors" map layer (admins only; GIS Explorer).
 *
 * Each person who chose to share their location while navigating, at their
 * latest position from GET /analysis/collector-locations/latest (the server
 * keeps only positions newer than its live window). Refreshes on the sharing
 * interval and when the tab becomes visible again.
 */
import { useEffect, useState } from "react";
import { Circle, CircleMarker, Tooltip } from "react-leaflet";
import { trackingApi, type LiveLocation } from "@/lib/api";
import { color } from "@/lib/ui/tokens";

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

export default function LiveCollectors({ intervalSeconds }: { intervalSeconds: number }) {
  const [rows, setRows] = useState<LiveLocation[]>([]);
  const [, tick] = useState(0);

  useEffect(() => {
    let ctl: AbortController | null = null;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      ctl?.abort();
      ctl = new AbortController();
      trackingApi.latest(ctl.signal).then(setRows).catch(() => { /* keep the last positions */ });
    };
    load();
    const t = window.setInterval(() => { load(); tick(n => n + 1); }, Math.max(5, intervalSeconds) * 1000);
    document.addEventListener("visibilitychange", load);
    return () => { ctl?.abort(); window.clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [intervalSeconds]);

  return (
    <>
      {rows.map(r => (
        <Circle key={`acc${r.user_id}`} center={[r.lat, r.lng]} radius={r.accuracy_m ?? 0} interactive={false}
          pathOptions={{ color: "#3D6690", weight: 1, fillColor: "#3D6690", fillOpacity: 0.08 }} />
      ))}
      {rows.map(r => (
        <CircleMarker key={r.user_id} center={[r.lat, r.lng]} radius={8}
          pathOptions={{ color: "#ffffff", weight: 2.5, fillColor: "#3D6690", fillOpacity: 1 }}>
          <Tooltip direction="top" offset={[0, -8]}>
            <strong>{r.full_name}</strong> <span style={{ color: color.inkSoft }}>· {r.role}</span><br />
            {ago(r.recorded_at)}
            {r.accuracy_m != null && <> · ±{Math.round(r.accuracy_m)} m</>}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}
