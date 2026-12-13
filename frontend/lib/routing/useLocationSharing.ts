"use client";

/**
 * Opt-in live location sharing while navigating.
 *
 * Only runs when the server enables it (GET /analysis/collector-location/config),
 * the account may share ("location_share"), and the user said yes for this
 * navigation session. Sends at most one real GPS fix per interval
 * (POST /analysis/collector-location); simulated positions are never sent.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, trackingApi, type LocationSharingConfig } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { NavFix } from "@/lib/routing/useLiveNavigation";

let configPromise: Promise<LocationSharingConfig | null> | null = null;

/** The server's sharing settings (fetched once per page load; null = unknown/unreachable). */
export function useLocationConfig(): LocationSharingConfig | null {
  const [cfg, setCfg] = useState<LocationSharingConfig | null>(null);
  useEffect(() => {
    let alive = true;
    configPromise ??= trackingApi.config().catch(() => { configPromise = null; return null; });
    void configPromise.then(c => { if (alive) setCfg(c); });
    return () => { alive = false; };
  }, []);
  return cfg;
}

/** "ask" = consent not given yet; "on" = sharing; "off" = declined or stopped. */
export type SharingState = "unavailable" | "ask" | "on" | "off";

type Toast = (message: string, type?: "success" | "error" | "info" | "warning") => void;

export function useLocationSharing(fix: NavFix | null, toast: Toast) {
  const { can } = useAuth();
  const cfg = useLocationConfig();
  const allowed = !!cfg?.enabled && can("location_share");
  const [choice, setChoice] = useState<"ask" | "on" | "off">("ask");
  const [lastSent, setLastSent] = useState<number | null>(null);
  const sentAt = useRef(0);
  const inFlight = useRef(false);

  const state: SharingState = allowed ? choice : "unavailable";

  useEffect(() => {
    if (state !== "on" || !fix || fix.simulated || !cfg || inFlight.current) return;
    const now = Date.now();
    if (now - sentAt.current < cfg.interval_seconds * 1000) return;
    sentAt.current = now;
    inFlight.current = true;
    trackingApi.share({
      lat: fix.lat, lng: fix.lng,
      accuracy_m: Math.min(10_000, Math.max(0, fix.accuracy)),
      heading_deg: fix.heading == null ? null : ((fix.heading % 360) + 360) % 360,
      recorded_at: new Date(fix.t).toISOString(),
    }).then(() => setLastSent(Date.now()))
      .catch(e => {
        // Permission or server switch-off: stop and say why. Network blips: try again next interval.
        if (e instanceof ApiError && (e.status === 403 || e.status === 401)) {
          setChoice("off");
          toast(e.message, "warning");
        }
      })
      .finally(() => { inFlight.current = false; });
  }, [state, fix, cfg, toast]);

  const start = useCallback(() => { sentAt.current = 0; setChoice("on"); }, []);
  const stop = useCallback(() => setChoice("off"), []);

  return { state, start, stop, lastSent, retentionDays: cfg?.retention_days ?? null };
}
