"use client";

/**
 * Live navigation in a compact pop-up (Leaflet + OSRM; no paid map SDK). It sits
 * in the bottom-right corner (a bottom card on phones), leaves the workspace
 * usable, and can be minimised to the maneuver banner and the time remaining.
 *
 * Opened from "Start navigation" (one establishment) or "Start trip navigation"
 * (every stop of a built trip, leg by leg). All logic lives in
 * lib/routing/useLiveNavigation.ts; this file is the map and the controls.
 * Client-only: import with next/dynamic({ ssr: false }).
 */
import { BasemapTiles } from "@/components/map/BasemapTiles";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Circle, CircleMarker, MapContainer, Marker, Polyline, Tooltip, ZoomControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  ChevronDown, ChevronUp, ExternalLink, Flag, LocateFixed, MoveUpRight, Play, Radio, Square, Undo2, Volume2, VolumeX, X,
} from "lucide-react";
import { toast } from "@/components/layout/Toast";
import { useAuth } from "@/lib/auth-context";
import { ROUTE_STYLE, toLatLngs, type NavigationIntent } from "@/lib/routing/collector-types";
import { formatDistance, maneuverIcon, type NavStep } from "@/lib/routing/nav-geo";
import { NAV, useLiveNavigation, type NavFix } from "@/lib/routing/useLiveNavigation";
import { useLocationSharing } from "@/lib/routing/useLocationSharing";
import { formatMinutes } from "@/components/routes/RankedEstablishmentList";
import { color as C, palette as P } from "@/lib/ui/tokens";

interface Props {
  intent: NavigationIntent;
  onExit: () => void;
}

// ── Map helpers ──────────────────────────────────────────────────────────────

const userIcon = L.divIcon({
  className: "wco-nav-user",
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  html: `<div class="wco-nav-user-wrap">
           <svg class="wco-nav-arrow" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
             <path d="M22 3 L30 17 L22 13.5 L14 17 Z" fill="#3D6690" stroke="#fff" stroke-width="1.5"/>
           </svg>
           <div class="wco-nav-dot"></div>
         </div>`,
});

function destIcon(label: string) {
  return L.divIcon({
    className: "wco-nav-dest", iconSize: [30, 30], iconAnchor: [15, 28],
    html: `<div style="width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);
             background:#A8423A;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);
             display:flex;align-items:center;justify-content:center">
             <span style="transform:rotate(45deg);color:#fff;font:800 12px system-ui">${label}</span></div>`,
  });
}

/** The blue dot: glides between fixes and rotates its arrow to the heading. */
function UserMarker({ fix }: { fix: NavFix }) {
  const map = useMap();
  const marker = useRef<L.Marker | null>(null);
  const shown = useRef<L.LatLng | null>(null);
  const anim = useRef<number | null>(null);

  useEffect(() => {
    const m = L.marker([fix.lat, fix.lng], { icon: userIcon, interactive: false, keyboard: false, zIndexOffset: 2000 });
    m.addTo(map);
    marker.current = m;
    shown.current = L.latLng(fix.lat, fix.lng);
    return () => { if (anim.current) cancelAnimationFrame(anim.current); m.remove(); };
    // Created once; position updates are animated below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  useEffect(() => {
    const m = marker.current;
    if (!m) return;
    const from = shown.current ?? L.latLng(fix.lat, fix.lng);
    const to = L.latLng(fix.lat, fix.lng);
    if (anim.current) cancelAnimationFrame(anim.current);
    const t0 = performance.now(), dur = 850;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;     // ease in-out
      const p = L.latLng(from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e);
      m.setLatLng(p);
      shown.current = p;
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, [fix.lat, fix.lng]);

  useEffect(() => {
    const el = marker.current?.getElement()?.querySelector<SVGElement>(".wco-nav-arrow");
    if (!el) return;
    el.style.display = fix.heading == null ? "none" : "block";
    el.style.transform = `rotate(${fix.heading ?? 0}deg)`;
  }, [fix.heading]);

  return null;
}

/** Follow mode: keep the user centred (~zoom 17); any manual pan pauses it. */
function FollowCamera({ fix, following, onUserPan }: { fix: NavFix | null; following: boolean; onUserPan: () => void }) {
  const map = useMap();
  const first = useRef(true);
  useEffect(() => {
    map.on("dragstart", onUserPan);
    return () => { map.off("dragstart", onUserPan); };
  }, [map, onUserPan]);
  useEffect(() => {
    if (!fix || !following) return;
    const zoom = first.current ? 17 : map.getZoom();
    first.current = false;
    map.setView([fix.lat, fix.lng], zoom, { animate: true });
  }, [fix, following, map]);
  return null;
}

function ManeuverIcon({ step, size = 44 }: { step: NavStep | null; size?: number }) {
  const icon = maneuverIcon(step);
  const box: React.CSSProperties = {
    width: size, height: size, borderRadius: 12, background: "rgba(255,255,255,0.16)",
    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
  };
  if (icon.kind === "arrive") return <div style={box} aria-hidden><Flag size={size * 0.5} strokeWidth={2.2} color={C.white} /></div>;
  if (icon.kind === "roundabout") {
    return (
      <div style={box} aria-hidden>
        <svg width={size * 0.7} height={size * 0.7} viewBox="0 0 24 24" fill="none" stroke={C.white} strokeWidth="2.4" strokeLinecap="round">
          <circle cx="12" cy="13" r="5" /><path d="M12 8V2M9 5l3-3 3 3" />
        </svg>
      </div>
    );
  }
  if (icon.kind === "uturn") {
    return (
      <div style={box} aria-hidden>
        <svg width={size * 0.7} height={size * 0.7} viewBox="0 0 24 24" fill="none" stroke={C.white} strokeWidth="2.4" strokeLinecap="round">
          <path d="M8 21V9a5 5 0 0110 0v4" /><path d="M15 10l3 3 3-3" />
        </svg>
      </div>
    );
  }
  return (
    <div style={box} aria-hidden>
      <svg width={size * 0.72} height={size * 0.72} viewBox="0 0 24 24"
        style={{ transform: `rotate(${icon.kind === "arrow" ? icon.rotate : 0}deg)` }}>
        <path d="M12 2l7 9h-4.5v11h-5V11H5z" fill={C.white} />
      </svg>
    </div>
  );
}

function clockAt(secondsFromNow: number): string {
  return new Date(Date.now() + secondsFromNow * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// ── Component ────────────────────────────────────────────────────────────────

export default function LiveNavigation({ intent, onExit }: Props) {
  const nav = useLiveNavigation(intent, toast);
  const sharing = useLocationSharing(nav.fix, toast);
  const { can } = useAuth();
  const [following, setFollowing] = useState(true);
  const [minimized, setMinimized] = useState(false);
  const pauseFollow = useCallback(() => setFollowing(false), []);
  const style = ROUTE_STYLE[intent.choice];
  const multi = nav.stops.length > 1;

  const routeLine = useMemo(() => (nav.route ? toLatLngs(nav.route.geometry) : []), [nav.route]);
  const traveled = nav.progress?.traveled ?? [];
  const remaining = nav.progress?.remaining ?? routeLine;
  const remainingS = nav.progress?.remainingS ?? (nav.route ? nav.route.duration_min * 60 : 0);
  const remainingM = nav.progress?.remainingM ?? (nav.route ? nav.route.distance_km * 1000 : 0);
  const start = nav.fix ?? intent.origin;

  function openRecords() {
    window.open(`/establishments?records=${nav.stop.establishment_id}`, "_blank", "noopener");
  }

  // Banner content
  let bannerMain: string;
  let bannerSub = "";
  if (nav.status === "finished") bannerMain = "Trip complete";
  else if (nav.status === "arrived") bannerMain = `You've arrived at ${nav.stop.name}`;
  else if (nav.rerouting) bannerMain = "Rerouting…";
  else if (nav.loadingLeg || !nav.route) bannerMain = "Finding the road route…";
  else if (!nav.fix) bannerMain = nav.simulate ? "Starting simulation…" : "Waiting for your location…";
  else {
    bannerMain = nav.progress?.bannerText ?? "Follow the route";
    bannerSub = nav.progress?.currentRoad ? `On ${nav.progress.currentRoad}` : "";
  }

  const arrived = nav.status === "arrived" || nav.status === "finished";
  const eta = nav.route ? formatMinutes(remainingS / 60) : "—";

  return (
    <section className="wco-nav-root" role="dialog" aria-modal="false" aria-label="Live navigation"
      data-minimized={minimized}>
      {/* ── Header ──────────────────────────────────────────────────────── */}
      <header className="wco-nav-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="wco-nav-eyebrow">
            Navigation{multi ? ` · stop ${nav.stopIndex + 1} of ${nav.stops.length}` : ""}
            {sharing.state === "on" && <span className="wco-nav-live"><Radio size={11} aria-hidden /> Sharing</span>}
          </div>
          <div className="wco-nav-dest-name" title={nav.stop.name}>{nav.stop.name}</div>
        </div>
        <button type="button" className="wco-nav-icon" onClick={() => setMinimized(m => !m)}
          aria-expanded={!minimized} aria-label={minimized ? "Expand navigation" : "Minimise navigation"}
          title={minimized ? "Expand" : "Minimise"}>
          {minimized ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
        </button>
        <button type="button" className="wco-nav-icon" onClick={onExit} aria-label="End navigation" title="End navigation">
          <X size={18} aria-hidden />
        </button>
      </header>

      {/* ── Maneuver banner ─────────────────────────────────────────────── */}
      <div className="wco-nav-banner" aria-live="polite">
        <ManeuverIcon size={minimized ? 34 : 40} step={arrived
          ? { type: "arrive", modifier: null, name: "", ref: null, distance_m: 0, duration_s: 0, bearing_after: null, exit: null }
          : nav.progress?.nextStep ?? null} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.25 }}>{bannerMain}</div>
          {bannerSub && !minimized && <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>{bannerSub}</div>}
        </div>
        {nav.progress && nav.status === "navigating" && !nav.rerouting && (
          <div style={{ fontSize: 19, fontWeight: 800, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
            {formatDistance(nav.progress.distToNextM)}
          </div>
        )}
      </div>

      {minimized ? (
        <div className="wco-nav-mini">
          <span className="wco-nav-eta">{eta}</span>
          {nav.route && <span>{formatDistance(remainingM)} · arrive {clockAt(remainingS)}</span>}
        </div>
      ) : (
        <div className="wco-nav-body">
          <div className="wco-nav-chips">
            <span className="wco-nav-chip" style={{ background: C.white, color: style.color }}>{style.label} route</span>
            {nav.simulate && <span className="wco-nav-chip" style={{ background: P.sea[600], color: C.white }}>Simulated{nav.drift ? " · drifting" : ""}</span>}
            {nav.weakAccuracy != null && !nav.simulate && (
              <span className="wco-nav-chip" style={{ background: C.amberBg, color: C.amberInk }}>
                Weak GPS (±{nav.weakAccuracy} m), waiting for a better fix
              </span>
            )}
            {!nav.wakeLockOn && (
              <span className="wco-nav-chip" style={{ background: C.bg, color: C.inkSoft }}
                title="This browser did not grant a screen wake lock">Screen may sleep</span>
            )}
          </div>

          {nav.geoError && !nav.simulate && (
            <div role="alert" className="wco-nav-alert">
              {nav.geoError.message}
              {nav.geoError.kind !== "timeout" && (
                <button type="button" className="wco-nav-btn" style={{ marginLeft: 8 }} onClick={nav.toggleSimulate}>
                  Simulate drive
                </button>
              )}
            </div>
          )}
          {!nav.route && !nav.loadingLeg && nav.status !== "finished" && (
            <div role="alert" className="wco-nav-alert">
              No road route yet.
              <button type="button" className="wco-nav-btn" style={{ marginLeft: 8 }} onClick={nav.retryLeg}>Retry</button>
            </div>
          )}

          {/* ── Location sharing consent (only when the server enables it) ── */}
          {sharing.state === "ask" && (
            <div className="wco-nav-consent" role="group" aria-label="Share live location">
              <div style={{ fontWeight: 650 }}>Share your live location with admins?</div>
              <div className="wco-nav-consent__text">
                Only while navigating. Deleted after {sharing.retentionDays ?? 30} days; stop any time.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="wco-nav-btn wco-nav-btn--primary" onClick={sharing.start}>Share location</button>
                <button type="button" className="wco-nav-btn" onClick={sharing.stop}>Not now</button>
              </div>
            </div>
          )}

          {/* ── Map ─────────────────────────────────────────────────────── */}
          {!arrived && (
            <div className="wco-nav-map">
              <MapContainer center={[start.lat, start.lng]} zoom={17} zoomControl={false}
                style={{ position: "absolute", inset: 0 }} attributionControl>
                <BasemapTiles />
                <ZoomControl position="bottomright" />
                <FollowCamera fix={nav.fix} following={following} onUserPan={pauseFollow} />

                {traveled.length > 1 && (
                  <Polyline positions={traveled} pathOptions={{ color: C.inkSoft, weight: 7, opacity: 0.85, lineCap: "round" }} />
                )}
                {remaining.length > 1 && (
                  <>
                    <Polyline positions={remaining} pathOptions={{ color: C.white, weight: 10, opacity: 0.9, lineCap: "round" }} />
                    <Polyline positions={remaining} pathOptions={{ color: style.color, weight: 7, opacity: 0.95, lineCap: "round",
                                                                   dashArray: style.dashed ? "12 9" : undefined }} />
                  </>
                )}

                {/* Later trip stops (small), current destination (pin) */}
                {nav.stops.slice(nav.stopIndex + 1).map((s, i) => (
                  <CircleMarker key={s.establishment_id} center={[s.lat, s.lng]} radius={8}
                    pathOptions={{ color: C.white, weight: 2, fillColor: C.inkSoft, fillOpacity: 1 }}>
                    <Tooltip direction="top">{`Stop ${nav.stopIndex + 2 + i}: ${s.name}`}</Tooltip>
                  </CircleMarker>
                ))}
                <Marker position={[nav.stop.lat, nav.stop.lng]} icon={destIcon(multi ? String(nav.stopIndex + 1) : "")}
                  interactive={false} keyboard={false} />

                {nav.fix && (
                  <>
                    <Circle center={[nav.fix.lat, nav.fix.lng]} radius={nav.fix.accuracy}
                      pathOptions={{ color: P.sea[500], weight: 1, fillColor: P.sea[500], fillOpacity: 0.12 }} interactive={false} />
                    <UserMarker fix={nav.fix} />
                  </>
                )}
              </MapContainer>
              {!following && (
                <button type="button" className="wco-nav-recenter" onClick={() => setFollowing(true)}>
                  <LocateFixed size={15} aria-hidden /> Re-center
                </button>
              )}
            </div>
          )}

          {/* ── Arrival ─────────────────────────────────────────────────── */}
          {arrived && (
            <div className="wco-nav-arrival" role="status">
              <div style={{ fontSize: 19, fontWeight: 800, color: C.forest, marginBottom: 12 }}>
                {nav.status === "finished" ? `All ${nav.stops.length} stops visited` : `You've arrived at ${nav.stop.name}`}
              </div>
              {nav.status === "arrived" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <button type="button" className="wco-nav-primary" onClick={openRecords}>
                    {can("edit") ? "Record WCO collection" : "View WCO records"} <ExternalLink size={14} aria-hidden style={{ verticalAlign: -2 }} />
                  </button>
                  {!can("edit") && (
                    <div style={{ fontSize: 12, color: C.inkSoft, lineHeight: 1.4 }}>
                      Your account can view records; a researcher or admin enters new ones.
                    </div>
                  )}
                  {multi && nav.stopIndex < nav.stops.length - 1 ? (
                    <button type="button" className="wco-nav-secondary" onClick={nav.nextStop}>
                      Continue to stop {nav.stopIndex + 2} of {nav.stops.length}: {nav.stops[nav.stopIndex + 1].name} →
                    </button>
                  ) : (
                    <button type="button" className="wco-nav-secondary" onClick={multi ? nav.nextStop : onExit}>
                      {multi ? "Finish trip" : "End navigation"}
                    </button>
                  )}
                </div>
              )}
              {nav.status === "finished" && (
                <button type="button" className="wco-nav-primary" onClick={onExit}>Close navigation</button>
              )}
            </div>
          )}

          {/* ── Time remaining, End, tools ──────────────────────────────── */}
          <div className="wco-nav-bottom">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: C.emerald, fontVariantNumeric: "tabular-nums" }}>
                  {eta}
                  <span style={{ fontSize: 13, fontWeight: 600, color: C.ink }}>
                    {nav.route ? ` · ${formatDistance(remainingM)} · ${clockAt(remainingS)}` : ""}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: C.inkSoft }}>
                  {nav.route ? "remaining · arrival" : "Waiting for route"}
                  {nav.fix && !nav.simulate && ` · GPS ±${Math.round(nav.fix.accuracy)} m`}
                </div>
              </div>
              <button type="button" className="wco-nav-end" onClick={onExit}>End</button>
            </div>

            <div className="wco-nav-tools">
              <button type="button" className="wco-nav-btn" onClick={nav.toggleMute} aria-pressed={!nav.muted}>
                {nav.muted ? <><VolumeX size={15} aria-hidden /> Voice off</> : <><Volume2 size={15} aria-hidden /> Voice on</>}
              </button>
              <button type="button" className="wco-nav-btn" onClick={nav.toggleSimulate} aria-pressed={nav.simulate}
                disabled={!nav.route}>
                {nav.simulate ? <><Square size={13} aria-hidden /> Stop simulation</> : <><Play size={13} aria-hidden /> Simulate drive</>}
              </button>
              {nav.simulate && (
                <>
                  <button type="button" className="wco-nav-btn" aria-pressed={nav.drift}
                    onClick={() => nav.setDrift(!nav.drift)} title={`Offset the fake position ${NAV.SIM_DRIFT_M} m to test rerouting`}>
                    {nav.drift ? <><Undo2 size={14} aria-hidden /> Back on route</> : <><MoveUpRight size={14} aria-hidden /> Drift off route</>}
                  </button>
                  <select aria-label="Simulation speed" className="wco-nav-btn" value={nav.simSpeed}
                    onChange={e => nav.setSimSpeed(Number(e.target.value))}>
                    {[1, 3, 10].map(s => <option key={s} value={s}>{s}× speed</option>)}
                  </select>
                </>
              )}
              {sharing.state === "on" && (
                <button type="button" className="wco-nav-btn" aria-pressed onClick={sharing.stop}
                  title={sharing.lastSent ? `Last sent ${new Date(sharing.lastSent).toLocaleTimeString()}` : "Waiting for a GPS fix"}>
                  <Radio size={14} aria-hidden /> Stop sharing
                </button>
              )}
              {sharing.state === "off" && (
                <button type="button" className="wco-nav-btn" onClick={sharing.start}>
                  <Radio size={14} aria-hidden /> Share location
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
