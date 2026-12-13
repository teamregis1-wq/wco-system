"use client";

/**
 * Live, browser-based turn-by-turn navigation along OSRM routes.
 *
 * - Tracking: navigator.geolocation.watchPosition (high accuracy); fixes with
 *   accuracy > 50 m are ignored (and reported as a weak signal).
 * - Progress: each fix is snapped onto the route line; remaining distance/time
 *   come from the remaining geometry and OSRM's per-step durations.
 * - Steps: the next maneuver and its distance drive the banner and voice.
 * - Rerouting: > 40 m off the route for 3 consecutive fixes → a new route from
 *   the current position with the same preference (fastest/shortest), at most
 *   once per 15 s.
 * - Arrival within 30 m; multi-stop trips advance leg by leg.
 * - Screen Wake Lock while navigating (re-acquired when the page becomes visible).
 * - "Simulate drive" moves a fake position along the route every second, with
 *   an optional 80 m drift to test rerouting.
 * Everything is released on unmount.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collectorApi } from "@/lib/api";
import { toLatLngs, type NavStop, type NavigationIntent, type RouteOptionOut } from "@/lib/routing/collector-types";
import {
  bannerText, bearingDeg, currentStepIndex, destinationPoint, haversineM, instructionText,
  pointAtDistance, prepareLine, remainingSeconds, snapToLine, splitAt, stepStarts,
  type NavStep, type Snap,
} from "@/lib/routing/nav-geo";

export const NAV = {
  MAX_ACCURACY_M: 50,
  OFF_ROUTE_M: 40,
  OFF_ROUTE_FIXES: 3,
  REROUTE_MIN_INTERVAL_MS: 15_000,
  ARRIVE_M: 30,
  VOICE_FAR_M: 400,
  VOICE_NEAR_M: 60,
  SIM_DRIFT_M: 80,
} as const;

export type NavStatus = "starting" | "navigating" | "arrived" | "finished";
export type NavErrorKind = "insecure" | "unsupported" | "denied" | "unavailable" | "timeout";

export interface NavFix {
  lat: number;
  lng: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  t: number;
  simulated: boolean;
}

export interface NavProgress {
  snap: Snap;
  traveled: [number, number][];
  remaining: [number, number][];
  remainingM: number;
  remainingS: number;
  stepIndex: number;
  /** The maneuver to announce next (null = only arrival left). */
  nextStep: NavStep | null;
  distToNextM: number;
  bannerText: string;
  currentRoad: string;
}

type Toast = (message: string, type?: "success" | "error" | "info" | "warning") => void;

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener: (type: "release", cb: () => void) => void;
}
type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
};

const MUTE_KEY = "wco_nav_muted";

function geoErrorMessage(kind: NavErrorKind): string {
  switch (kind) {
    case "insecure":
      return "Location needs a secure connection. Open the site over https:// (or on localhost). "
           + "You can still try the route with Simulate drive.";
    case "unsupported":
      return "This browser cannot share its location. Use a recent Chrome, Safari or Firefox, or Simulate drive.";
    case "denied":
      return "Location permission was denied. Allow location for this site in the browser's settings "
           + "(the lock or ⓘ icon next to the address), then reopen navigation.";
    case "unavailable":
      return "GPS position unavailable. Move to an open area, turn on Location / GPS on the phone, and wait a moment.";
    case "timeout":
      return "Still waiting for a GPS fix…";
  }
}

export function useLiveNavigation(intent: NavigationIntent, toast: Toast) {
  const stops: NavStop[] = useMemo(
    () => (intent.stops?.length ? intent.stops : [intent.destination]), [intent]);
  const choice = intent.choice;

  const [stopIndex, setStopIndex] = useState(0);
  const [route, setRoute] = useState<RouteOptionOut | null>(intent.route);
  const [routeVersion, setRouteVersion] = useState(0);
  const [loadingLeg, setLoadingLeg] = useState(!intent.route);
  const [fix, setFix] = useState<NavFix | null>(null);
  const [weakAccuracy, setWeakAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<{ kind: NavErrorKind; message: string } | null>(null);
  const [status, setStatus] = useState<NavStatus>("starting");
  const [rerouting, setRerouting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [simulate, setSimulate] = useState(false);
  const [drift, setDrift] = useState(false);
  const [simSpeed, setSimSpeed] = useState(1);
  const [wakeLockOn, setWakeLockOn] = useState(false);

  const offCount = useRef(0);
  const lastReroute = useRef(0);
  const busy = useRef(false);
  const lastAccepted = useRef<NavFix | null>(null);
  const lastHeading = useRef<number | null>(null);
  const spoken = useRef<Set<string>>(new Set());
  const mutedRef = useRef(false);
  const driftRef = useRef(false);
  const simAlong = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const m = typeof window !== "undefined" && window.localStorage.getItem(MUTE_KEY) === "1";
    setMuted(m);
    mutedRef.current = m;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { driftRef.current = drift; }, [drift]);

  const line = useMemo(() => (route ? prepareLine(toLatLngs(route.geometry)) : null), [route]);
  const steps: NavStep[] = useMemo(() => route?.steps ?? [], [route]);
  const starts = useMemo(() => stepStarts(steps), [steps]);
  const stop = stops[stopIndex];

  // ── Voice ─────────────────────────────────────────────────────────────────
  const speak = useCallback((text: string) => {
    if (mutedRef.current || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      window.speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(prev => {
      const next = !prev;
      mutedRef.current = next;
      window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      if (next && "speechSynthesis" in window) window.speechSynthesis.cancel();
      return next;
    });
  }, []);

  // ── Routes: first leg, next stops, reroutes ───────────────────────────────
  const fetchRoute = useCallback(async (from: { lat: number; lng: number }, target: NavStop,
                                        reason: "leg" | "reroute"): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    if (reason === "reroute") { setRerouting(true); toast("Rerouting…", "info"); speak("Rerouting."); }
    else setLoadingLeg(true);
    try {
      const res = await collectorApi.routeOptions(from.lat, from.lng, target.establishment_id, choice);
      const opt = res.routes[choice] ?? res.routes.fastest ?? res.routes.shortest;
      if (!mounted.current) return false;
      if (res.routing_source !== "osrm" || !opt) {
        toast(reason === "reroute"
          ? "Could not compute a new route. Keep going; we'll try again shortly."
          : "Road route unavailable right now. Try again in a moment.", "warning");
        return false;
      }
      setRoute(opt);
      setRouteVersion(v => v + 1);
      spoken.current.clear();
      offCount.current = 0;
      return true;
    } catch (e) {
      if (mounted.current) toast(e instanceof Error ? e.message : String(e), "error");
      return false;
    } finally {
      busy.current = false;
      if (mounted.current) { setRerouting(false); setLoadingLeg(false); }
    }
  }, [choice, speak, toast]);

  // Trip (or any intent without a route): fetch the first leg from the start point.
  useEffect(() => {
    if (!intent.route) void fetchRoute(intent.origin, stops[0], "leg");
  }, [intent, stops, fetchRoute]);

  // ── Geolocation ───────────────────────────────────────────────────────────
  const acceptFix = useCallback((f: NavFix) => {
    const prev = lastAccepted.current;
    let heading = f.heading;
    if (heading == null || !isFinite(heading) || (f.speed != null && f.speed < 0.5 && !f.simulated)) {
      heading = prev && haversineM(prev, f) > 3 ? bearingDeg(prev, f) : lastHeading.current;
    }
    lastHeading.current = heading;
    const accepted = { ...f, heading };
    lastAccepted.current = accepted;
    setFix(accepted);
  }, []);

  useEffect(() => {
    if (simulate) return;
    if (typeof window === "undefined") return;
    if (!window.isSecureContext) {
      setGeoError({ kind: "insecure", message: geoErrorMessage("insecure") });
      return;
    }
    if (!("geolocation" in navigator)) {
      setGeoError({ kind: "unsupported", message: geoErrorMessage("unsupported") });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      pos => {
        const c = pos.coords;
        if (c.accuracy > NAV.MAX_ACCURACY_M) { setWeakAccuracy(Math.round(c.accuracy)); return; }
        setWeakAccuracy(null);
        setGeoError(null);
        acceptFix({ lat: c.latitude, lng: c.longitude, accuracy: c.accuracy,
                    heading: c.heading, speed: c.speed, t: pos.timestamp, simulated: false });
      },
      err => {
        const kind: NavErrorKind = err.code === err.PERMISSION_DENIED ? "denied"
          : err.code === err.POSITION_UNAVAILABLE ? "unavailable" : "timeout";
        setGeoError({ kind, message: geoErrorMessage(kind) });
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [simulate, acceptFix]);

  // ── Simulated drive (1 tick per second along the route) ───────────────────
  useEffect(() => {
    if (!simulate || !line || !route) return;
    // Continue from wherever the (last) position projects onto this route.
    simAlong.current = lastAccepted.current ? snapToLine(line, lastAccepted.current).alongM : 0;
    const speed = Math.min(15, Math.max(4, route.distance_km * 1000 / Math.max(1, route.duration_min * 60)));
    const timer = window.setInterval(() => {
      simAlong.current = Math.min(line.total, simAlong.current + speed * simSpeed);
      const at = pointAtDistance(line, simAlong.current);
      const p = driftRef.current ? destinationPoint(at.point, at.bearing + 90, NAV.SIM_DRIFT_M) : at.point;
      acceptFix({ lat: p.lat, lng: p.lng, accuracy: 5, heading: at.bearing, speed,
                  t: Date.now(), simulated: true });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [simulate, line, route, simSpeed, acceptFix]);

  const toggleSimulate = useCallback(() => {
    setSimulate(v => {
      if (v) setDrift(false);
      return !v;
    });
    setGeoError(null);
  }, []);

  // ── Progress (derived) ────────────────────────────────────────────────────
  const progress: NavProgress | null = useMemo(() => {
    if (!fix || !line || !route) return null;
    const snap = snapToLine(line, fix);
    const { traveled, remaining } = splitAt(line, snap);
    const stepIndex = currentStepIndex(starts, snap.alongM);
    const nextStep = steps[stepIndex + 1] ?? null;
    const distToNextM = nextStep ? Math.max(0, starts[stepIndex + 1] - snap.alongM) : Math.max(0, line.total - snap.alongM);
    const remainingS = remainingSeconds(steps, starts, snap.alongM,
                                        { totalM: line.total, totalS: route.duration_min * 60 });
    const cur = steps[stepIndex];
    return {
      snap, traveled, remaining, remainingS, stepIndex, nextStep, distToNextM,
      remainingM: Math.max(0, line.total - snap.alongM),
      bannerText: nextStep ? bannerText(nextStep, distToNextM, stop?.name)
                           : `In ${Math.round(distToNextM)} m, arrive at ${stop?.name ?? "your destination"}.`,
      currentRoad: cur ? (cur.name || cur.ref || "") : "",
    };
  }, [fix, line, route, steps, starts, stop]);

  // ── Per-fix decisions: arrival, off-route, voice ──────────────────────────
  useEffect(() => {
    if (!fix || !stop || status === "finished" || status === "arrived") return;
    if (haversineM(fix, stop) <= NAV.ARRIVE_M) {
      setStatus("arrived");
      speak(`You have arrived at ${stop.name}.`);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([120, 80, 120]);
      return;
    }
    if (status === "starting" && progress) setStatus("navigating");
    if (!progress) return;

    // Off route: > 40 m from the line for 3 consecutive fixes.
    offCount.current = progress.snap.offsetM > NAV.OFF_ROUTE_M ? offCount.current + 1 : 0;
    if (offCount.current >= NAV.OFF_ROUTE_FIXES && !busy.current
        && Date.now() - lastReroute.current >= NAV.REROUTE_MIN_INTERVAL_MS) {
      lastReroute.current = Date.now();
      void fetchRoute(fix, stop, "reroute");
      return;
    }

    // Voice: a heads-up ~400 m before each maneuver and a prompt just before it.
    const k = progress.stepIndex + 1;
    const next = progress.nextStep;
    if (next) {
      const farKey = `${routeVersion}:${k}:far`, nearKey = `${routeVersion}:${k}:near`;
      if (progress.distToNextM <= NAV.VOICE_NEAR_M && !spoken.current.has(nearKey)) {
        spoken.current.add(nearKey).add(farKey);
        speak(`${instructionText(next, stop.name)}.`);
      } else if (progress.distToNextM <= NAV.VOICE_FAR_M && !spoken.current.has(farKey)) {
        spoken.current.add(farKey);
        speak(progress.bannerText);
      }
    }
  }, [fix, progress, stop, status, routeVersion, fetchRoute, speak]);

  // ── Multi-stop ────────────────────────────────────────────────────────────
  const nextStop = useCallback(() => {
    const i = stopIndex + 1;
    if (i >= stops.length) { setStatus("finished"); speak("Trip complete."); return; }
    setStopIndex(i);
    setStatus("starting");
    setRoute(null);
    const from = lastAccepted.current ?? stops[stopIndex];
    void fetchRoute(from, stops[i], "leg");
  }, [stopIndex, stops, fetchRoute, speak]);

  const retryLeg = useCallback(() => {
    const from = lastAccepted.current ?? (stopIndex === 0 ? intent.origin : stops[stopIndex - 1]);
    void fetchRoute(from, stops[stopIndex], "leg");
  }, [fetchRoute, intent.origin, stopIndex, stops]);

  // ── Screen Wake Lock ──────────────────────────────────────────────────────
  useEffect(() => {
    const wl = (navigator as NavigatorWithWakeLock).wakeLock;
    if (!wl) return;
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;
    async function acquire() {
      if (cancelled || document.visibilityState !== "visible" || !wl) return;
      try {
        sentinel = await wl.request("screen");
        if (cancelled) { void sentinel.release(); return; }
        setWakeLockOn(true);
        sentinel.addEventListener("release", () => { if (!cancelled) setWakeLockOn(false); });
      } catch {
        setWakeLockOn(false);       // e.g. battery saver; navigation still works
      }
    }
    void acquire();
    const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  // Stop speaking when navigation closes.
  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  return {
    stops, stopIndex, stop, route, routeVersion, loadingLeg, fix, weakAccuracy, geoError,
    status, rerouting, progress, muted, toggleMute, simulate, toggleSimulate, drift, setDrift,
    simSpeed, setSimSpeed, wakeLockOn, nextStop, retryLeg,
  };
}
