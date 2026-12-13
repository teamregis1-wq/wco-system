"use client";

/**
 * Settings (every role): this browser's display preferences, the account, and
 * locally stored workspace data. Nothing here is sent to the server except the
 * existing change-password request.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Crosshair, KeyRound, RotateCcw, Shield, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { trackingApi } from "@/lib/api";
import { useLocationConfig } from "@/lib/routing/useLocationSharing";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { ENABLED_BASEMAPS, basemapById } from "@/lib/map/basemaps";
import { viewStore } from "@/lib/map/map-stores";
import { loadSavedViews, storeSavedViews } from "@/lib/map/view-state";
import ChangePasswordModal from "@/components/auth/ChangePasswordModal";
import { Button } from "@/components/ui/Button";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { toast } from "@/components/layout/Toast";
import DocPanel from "@/components/workspace/DocPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { InfoTip } from "@/components/ui/InfoTip";
import { RESET_LAYOUT_EVENT } from "@/components/ui/FloatingPanel";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

const ROLE_TEXT: Record<string, string> = {
  admin: "Administrator: everything, including users, roles, the audit log and deleting establishments.",
  researcher: "Researcher: add and edit establishments, WCO records and quality tests; import data; save routes; retrain the model.",
  viewer: "Viewer: read-only access to the map, analytics and forecasts; routes can be planned but not saved.",
  collector: "Collector: the Collector Finder, collection trips (saved) and live navigation, plus read-only views.",
};

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className="atlas-btn atlas-btn--sm"
          title={o.hint} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

export default function SettingsModule() {
  const { user, can } = useAuth();
  const prefs = usePrefs();
  const { registerLayers, setMarkerColor, map } = useWorkspace();
  const [pw, setPw] = useState(false);
  const [views, setViews] = useState(0);
  const [confirmViews, setConfirmViews] = useState(false);
  const [confirmLoc, setConfirmLoc] = useState(false);
  const [deletingLoc, setDeletingLoc] = useState(false);
  const sharingCfg = useLocationConfig();

  useEffect(() => { registerLayers([]); }, [registerLayers]);
  useEffect(() => { setViews(loadSavedViews().length); }, []);

  function useCurrentView() {
    const v = viewStore.get();
    if (!v) { toast("The map has not loaded yet.", "warning"); return; }
    setPrefs({ startView: { lat: +v.lat.toFixed(6), lng: +v.lng.toFixed(6), zoom: v.zoom } });
    toast("New sessions will start at the current map view.", "success");
  }

  async function deleteMyLocations() {
    setDeletingLoc(true);
    try {
      await trackingApi.deleteMine();
      toast("Your location history was deleted.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setDeletingLoc(false); setConfirmLoc(false);
    }
  }

  function resetSession() {
    try {
      Object.keys(sessionStorage).filter(k => k.startsWith("atlas.")).forEach(k => sessionStorage.removeItem(k));
      Object.keys(localStorage).filter(k => k.startsWith("atlas.panel.") || k.startsWith("atlas.doc.")).forEach(k => localStorage.removeItem(k));
    } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event(RESET_LAYOUT_EVENT));
    toast("Layout reset.", "info");
  }

  return (
    <DocPanel mode="full" label="Settings">
      <div className="est-page settings-page">
        <PageHeader title="Settings" context={user ? `${user.full_name} · ${user.role}` : undefined} />
        <section className="grp" aria-label="Display">
          <h2 className="t-label grp__label">
            Display
            <InfoTip label="About these preferences">Stored in this browser only. Basemaps are configured in lib/map/basemaps.ts (see docs/basemaps.md).</InfoTip>
          </h2>
          <dl className="box kv settings-kv s-flat">
            <dt>Color map markers by
              <InfoTip label="About Color by">The default for new sessions in the GIS Explorer; the layer menu can still switch it.</InfoTip>
            </dt>
            <dd><Choice label="Color map markers by" value={prefs.markerColor}
              onChange={v => { setPrefs({ markerColor: v }); setMarkerColor(v); }}
              options={[{ id: "class", label: "Establishment type" }, { id: "gi", label: "Hotspot" }]} /></dd>
            <dt>Basemap</dt>
            <dd>{ENABLED_BASEMAPS.length > 1
              ? <Choice label="Basemap" value={basemapById(prefs.basemap).id} onChange={v => setPrefs({ basemap: v })}
                  options={ENABLED_BASEMAPS.map(b => ({ id: b.id, label: b.label }))} />
              : <span style={{ fontWeight: 500 }}>{basemapById(prefs.basemap).label}</span>}</dd>
            <dt>Start view</dt>
            <dd>
              <span className="t-mono-sm" style={{ fontWeight: 500 }}
                title={prefs.startView ? "New sessions open at this view" : "New sessions open on Batangas City"}>
                {prefs.startView ? `${prefs.startView.lat.toFixed(4)}, ${prefs.startView.lng.toFixed(4)} · z${prefs.startView.zoom}` : "City · z13"}
              </span>
              {prefs.startView
                ? <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setPrefs({ startView: null })}>City extent</Button>
                : <Button size="sm" icon={Crosshair} disabled={!map} onClick={useCurrentView}>Use current view</Button>}
            </dd>
          </dl>
        </section>

        <section className="grp" aria-label="Account">
          <h2 className="t-label grp__label">Account</h2>
          {user && (
            <dl className="box kv s-flat">
              <dt>Name</dt><dd className="trunc" title={user.full_name}>{user.full_name}</dd>
              <dt>Email</dt><dd className="t-mono-sm trunc" title={user.email}>{user.email}</dd>
              <dt>Role
                <InfoTip label="About this role">{ROLE_TEXT[user.role] ?? user.role}</InfoTip>
              </dt><dd style={{ textTransform: "capitalize" }}>{user.role}</dd>
            </dl>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Button size="sm" icon={KeyRound} onClick={() => setPw(true)}>Change password</Button>
            {can("admin") && <Link href="/admin" className="atlas-btn atlas-btn--sm" style={{ textDecoration: "none" }}><Shield size={14} aria-hidden /> Administration</Link>}
          </div>
        </section>

        {can("location_share") && sharingCfg && (
          <section className="grp" aria-label="Location sharing">
            <h2 className="t-label grp__label">
              Location sharing
              <InfoTip label="About location sharing">
                When you start live navigation you are asked whether to share your GPS position with admins, about every{" "}
                {sharingCfg.interval_seconds} seconds while navigation is open. Simulated drives are never shared.
                Positions are deleted automatically after {sharingCfg.retention_days} days.
              </InfoTip>
            </h2>
            <dl className="box kv s-flat">
              <dt>Status</dt>
              <dd style={{ fontWeight: 500 }}>
                <span className="status-chip__dot" style={{ background: sharingCfg.enabled ? "var(--atlas-fresh)" : "var(--atlas-muted)" }} aria-hidden />
                {sharingCfg.enabled ? "Asked at each navigation" : "Off on this server"}
              </dd>
              <dt>Kept for</dt><dd><span className="atlas-mono">{sharingCfg.retention_days}</span><span className="t-unit">days</span></dd>
              <dt>My history</dt>
              <dd><Button size="sm" variant="danger" icon={Trash2} disabled={deletingLoc} onClick={() => setConfirmLoc(true)}>Delete</Button></dd>
            </dl>
          </section>
        )}

        <section className="grp" aria-label="Stored in this browser">
          <h2 className="t-label grp__label">Stored in this browser</h2>
          <dl className="box kv s-flat">
            <dt>Saved map views</dt>
            <dd><span className="atlas-mono">{views}</span>
              <Button size="sm" variant="danger" icon={Trash2} disabled={!views}
                onClick={() => setConfirmViews(true)}>Delete</Button></dd>
            <dt>Layout
              <InfoTip label="About layout">Panel positions and sizes, and layer visibility.</InfoTip>
            </dt>
            <dd><Button size="sm" icon={RotateCcw} onClick={resetSession}>Reset</Button></dd>
          </dl>
        </section>
      </div>
      {pw && <ChangePasswordModal onClose={() => setPw(false)} />}
      {confirmLoc && (
        <ConfirmDialog title="Delete your location history?" confirmLabel="Delete" busy={deletingLoc}
          onCancel={() => setConfirmLoc(false)} onConfirm={() => void deleteMyLocations()}>
          Every location this account has shared is deleted from the server. This cannot be undone.
        </ConfirmDialog>
      )}
      {confirmViews && (
        <ConfirmDialog title={`Delete ${views} saved map view${views !== 1 ? "s" : ""}?`} confirmLabel="Delete"
          onCancel={() => setConfirmViews(false)}
          onConfirm={() => { storeSavedViews([]); setViews(0); setConfirmViews(false); toast("Saved views deleted.", "info"); }}>
          The views saved in this browser are removed. Data on the server is not affected.
        </ConfirmDialog>
      )}
    </DocPanel>
  );
}
