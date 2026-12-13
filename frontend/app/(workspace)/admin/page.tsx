"use client";

/**
 * Administration (admin role; the API enforces it too). Same endpoints and
 * actions as before, restyled:
 *   system figures    GET /auth/system-stats
 *   users             GET /auth/users · POST /auth/users · PATCH /auth/users/{id}/role
 *                     PATCH /auth/users/{id}/password · DELETE /auth/users/{id} · CSV export
 *   model training    GET /forecast/training-status (polled) · POST /forecast/train
 *   audit log         GET /auth/audit-logs[?resource_type=] · CSV export · entry details
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, FileDown, KeyRound, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useAuth, type Role } from "@/lib/auth-context";
import { downloadCSV } from "@/lib/establishments/csv";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { RETRAIN_NOTE, retrainLabel } from "@/lib/data";
import PasswordInput from "@/components/auth/PasswordInput";
import ChangePasswordModal from "@/components/auth/ChangePasswordModal";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { DataTable, MTh, NameCell, StatusDot, type Column } from "@/components/ui/DataTable";
import { InfoTip } from "@/components/ui/InfoTip";
import { SectionLabel, fmt } from "@/components/ui/Readout";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { toast } from "@/components/layout/Toast";
import DocPanel from "@/components/workspace/DocPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { apiFetch } from "@/components/establishments/dialogs";
import dynamic from "next/dynamic";

const BacktestPanel = dynamic(() => import("@/components/forecast/BacktestPanel"), { ssr: false, loading: () => <Skeleton height={240} /> });

interface UserRow { id: number; email: string; full_name: string; role: Role; created_at: string }
interface AuditEntry { id: number; user_email: string; action: string; resource_type: string; resource_id: number | null; details: string | null; created_at: string }
interface Stats { total_users: number; total_establishments: number; active_establishments: number; total_wco_records: number; total_wco_liters: number }

const ROLE_ORDER: Role[] = ["admin", "researcher", "collector", "viewer"];
const ROLE_META: Record<Role, { label: string; can: string; cannot: string }> = {
  admin:      { label: "Admin", can: "Manage users and roles, delete establishments, audit log, retraining, and everything researchers can do", cannot: "—" },
  researcher: { label: "Researcher", can: "Add and edit establishments, enter and import WCO records, quality tests, route history, retrain the forecast model", cannot: "Manage users" },
  collector:  { label: "Collector", can: "Collector Finder (nearest + most WCO), build and save collection trips, live navigation, read-only views", cannot: "Change establishment or WCO data" },
  viewer:     { label: "Viewer", can: "Map, hot spots, analytics and forecasts; plan routes (not saved)", cannot: "Change any data" },
};
const RESOURCE_LABEL: Record<string, string> = {
  establishment: "Establishment", wco_record: "WCO record", quality_test: "Quality test",
  simulation_run: "Simulation run", lstm_training: "LSTM training", user: "User",
};
const errText = (e: unknown) => String(e).replace(/^(Type)?Error:\s*/, "");
const fmtTime = fmtDateTime;

type Section = "users" | "model" | "audit";

export default function AdminModule() {
  const { can, loading } = useAuth();
  if (loading) return null;
  if (!can("admin")) {
    return (
      <DocPanel mode="full" label="Administration">
        <div className="est-page">
          <PageHeader title="Administration" />
          <EmptyState title="Administrators only">Your role cannot manage users, the audit log or model training. Settings has your own account and preferences.</EmptyState>
        </div>
      </DocPanel>
    );
  }
  return <AdminContent />;
}

function AdminContent() {
  const { registerLayers } = useWorkspace();
  const [section, setSection] = useState<Section>("users");
  const stats = useStatsData();
  useEffect(() => { registerLayers([]); }, [registerLayers]);
  const sectionRead = useRef(false);
  useEffect(() => {
    // Once per visit (a second run would read back the default this page has just written to the URL).
    if (sectionRead.current) return;
    sectionRead.current = true;
    const s = new URLSearchParams(window.location.search).get("section");
    if (s === "users" || s === "model" || s === "audit") setSection(s);
  }, []);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("section", section);
    window.history.replaceState(window.history.state, "", u.toString());
  }, [section]);

  return (
    <DocPanel mode="full" label="Administration">
      <div style={{ padding: "16px 16px 0" }}>
        <PageHeader title="Administration"
          context={stats.data
            ? `${stats.data.total_users} users · ${stats.data.total_establishments} establishments (${stats.data.active_establishments} active) · ${fmt(stats.data.total_wco_records)} weekly records`
            : stats.error ? `System figures unavailable: ${stats.error}` : "—"}>
          <Tabs idPrefix="adm" label="Administration sections" value={section} onChange={v => setSection(v as Section)}
            items={[{ id: "users", label: "Users and roles" }, { id: "model", label: "Forecast model" }, { id: "audit", label: "Audit log" }]} />
        </PageHeader>
      </div>
      {section === "users" ? <UsersSection onChanged={stats.reload} /> : section === "model" ? <ModelSection /> : <AuditSection />}
    </DocPanel>
  );
}

function useStatsData() {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    apiFetch<Stats>("/auth/system-stats").then(s => { setData(s); setError(null); }).catch(e => setError(errText(e)));
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload };
}

// ── Users ───────────────────────────────────────────────────────────────────

function UsersSection({ onChanged }: { onChanged: () => void }) {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Role | "all">("all");
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<UserRow | null>(null);
  const [ownPw, setOwnPw] = useState(false);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const [roleBusy, setRoleBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setUsers(await apiFetch<UserRow[]>("/auth/users")); } catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // A role change takes effect at once (the API enforces it), so the toast offers Undo to the previous role.
  async function changeRole(id: number, role: Role, undo = false) {
    const before = users?.find(u => u.id === id);
    // Undo runs from the toast's closure, where `users` still holds the old role: skip the no-change check there.
    if (!before || (!undo && before.role === role)) return;
    setRoleBusy(id);
    try {
      const updated = await apiFetch<UserRow>(`/auth/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role }) });
      setUsers(prev => prev?.map(u => (u.id === id ? updated : u)) ?? prev);
      const name = before.full_name || before.email;
      if (undo) toast(`${name} is back to ${ROLE_META[role].label}.`, "info");
      else toast(`${name}: ${ROLE_META[before.role].label} → ${ROLE_META[role].label}.`, "info",
        { label: "Undo", onClick: () => void changeRole(id, before.role, true) });
    } catch (e) { toast(`Role not changed: ${errText(e)}`, "error"); }
    finally { setRoleBusy(null); }
  }
  async function remove(id: number) {
    try {
      await apiFetch(`/auth/users/${id}`, { method: "DELETE" });
      setUsers(prev => prev?.filter(u => u.id !== id) ?? prev);
      setConfirmDel(null); onChanged();
      toast("User deleted.", "info");
    } catch (e) { toast(errText(e), "error"); }
  }

  const counts = useMemo(() => Object.fromEntries(ROLE_ORDER.map(r => [r, (users ?? []).filter(u => u.role === r).length])) as Record<Role, number>, [users]);
  const shown = (users ?? []).filter(u => filter === "all" || u.role === filter);

  return (
    <>
      <section className="ws-section" aria-label="Users">
        <div className="ws-section__head">
          <div>
            <SectionLabel as="h2" className="table-title">Users</SectionLabel>
            <div className="atlas-soft" style={{ fontSize: 12 }}>{users ? `${users.length} account${users.length !== 1 ? "s" : ""}` : "Loading"}</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <Button size="sm" icon={FileDown} disabled={!users?.length}
              onClick={() => users && downloadCSV(users.map(u => ({ id: u.id, email: u.email, full_name: u.full_name, role: u.role, created_at: u.created_at })), "users.csv")}>CSV</Button>
            <Button size="sm" variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add user</Button>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label="Filter by role">
          <Chip selected={filter === "all"} onClick={() => setFilter("all")}>All <span className="atlas-mono">{users?.length ?? 0}</span></Chip>
          {ROLE_ORDER.map(r => <Chip key={r} selected={filter === r} onClick={() => setFilter(f => (f === r ? "all" : r))}>{ROLE_META[r].label} <span className="atlas-mono">{counts[r]}</span></Chip>)}
        </div>
        {error ? <ErrorState message={error} onRetry={() => void load()} />
          : !users ? <Skeleton height={160} />
          : !shown.length ? <EmptyState title={`No ${filter === "all" ? "" : ROLE_META[filter].label.toLowerCase() + " "}accounts`}
              action={<Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add user</Button>}>Create one with Add user.</EmptyState>
          : (
            <DataTable caption="Users" columnsMenu={false} rows={shown} rowId={u => u.id}
              columns={[
                { key: "name", header: "Name", minWidth: 200, sortValue: u => u.full_name,
                  render: u => <NameCell name={u.full_name} meta={u.id === me?.id ? "You" : undefined} /> },
                { key: "email", header: "Email", minWidth: 200, sortValue: u => u.email, render: u => u.email },
                { key: "role", header: "Role", width: 160, sortValue: u => u.role,
                  render: u => u.id === me?.id ? ROLE_META[u.role].label : (
                    <select className="ws-select" aria-label={`Role of ${u.full_name}`} value={u.role} disabled={roleBusy === u.id}
                      onChange={e => void changeRole(u.id, e.target.value as Role)}>
                      {ROLE_ORDER.map(r => <option key={r} value={r}>{ROLE_META[r].label}</option>)}
                    </select>
                  ) },
                { key: "joined", header: "Joined", width: 128, sortValue: u => u.created_at,
                  render: u => fmtDate(u.created_at) },
                { key: "actions", header: "Actions", width: 300, align: "right",
                  render: u => u.id === me?.id
                    ? <div className="btn-equal" style={{ marginLeft: "auto" }}><Button size="sm" icon={KeyRound} onClick={() => setOwnPw(true)}>Change password</Button></div>
                    : confirmDel === u.id
                      ? <div className="btn-equal" style={{ marginLeft: "auto" }}>
                          <Button size="sm" variant="danger" onClick={() => void remove(u.id)}>Confirm delete</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmDel(null)}>Cancel</Button>
                        </div>
                      : <div className="btn-equal" style={{ marginLeft: "auto" }}>
                          <Button size="sm" icon={KeyRound} onClick={() => setResetFor(u)}>Reset password</Button>
                          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirmDel(u.id)}>Delete</Button>
                        </div> },
              ] as Column<UserRow>[]} />
          )}
      </section>

      <section className="ws-section" aria-label="What each role can do" style={{ borderBottom: 0 }}>
        <SectionLabel as="h2" className="table-title">What each role can do</SectionLabel>
        <table className="ws-metrics" aria-label="Role permissions">
          <thead><tr><MTh label="Role" align="left" width={140} /><MTh label="Can" align="left" /><MTh label="Cannot" align="left" /></tr></thead>
          <tbody>{ROLE_ORDER.map(r => (
            <tr key={r}><td data-align="left" style={{ fontWeight: 600 }}>{ROLE_META[r].label}</td>
              <td data-align="left">{ROLE_META[r].can}</td><td data-align="left" className="atlas-soft">{ROLE_META[r].cannot}</td></tr>
          ))}</tbody>
        </table>
      </section>

      {adding && <AddUserDialog onClose={() => setAdding(false)} onCreated={() => { void load(); onChanged(); }} />}
      {resetFor && <ResetPasswordDialog user={resetFor} onClose={() => setResetFor(null)} />}
      {ownPw && <ChangePasswordModal onClose={() => setOwnPw(false)} />}
    </>
  );
}

function AddUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [email, setEmail] = useState(""), [name, setName] = useState(""), [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      // Admin-only endpoint: the public /auth/register can only create viewers.
      await apiFetch("/auth/users", { method: "POST", body: JSON.stringify({ email, full_name: name, password, role }) });
      toast("User created.", "success"); onCreated(); onClose();
    } catch (err) { setError(errText(err)); }
    finally { setBusy(false); }
  }
  return (
    <Dialog title="Add user" onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label className="ws-field"><span className="atlas-label">Full name</span>
          <input className="ws-input" value={name} onChange={e => setName(e.target.value)} required autoComplete="off" /></label>
        <label className="ws-field"><span className="atlas-label">Email</span>
          <input className="ws-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="off" /></label>
        <label className="ws-field"><span className="atlas-label">Password</span>
          <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={password} onChange={e => setPassword(e.target.value)}
            required minLength={8} placeholder="At least 8 characters" autoComplete="new-password" /></label>
        <div className="ws-field"><span className="atlas-label" id="new-role">Role</span>
          <div role="radiogroup" aria-labelledby="new-role" style={{ display: "grid", gap: 4 }}>
            {ROLE_ORDER.map(r => (
              <button key={r} type="button" role="radio" aria-checked={role === r} className="ws-option" onClick={() => setRole(r)}>
                <span style={{ fontWeight: 600, width: 90 }}>{ROLE_META[r].label}</span>
                <span className="atlas-soft" style={{ fontSize: 12, flex: 1 }}>{ROLE_META[r].can}</span>
              </button>
            ))}
          </div>
        </div>
        {error && <div role="alert" className="ws-alert">{error}</div>}
        <Button type="submit" variant="primary" loading={busy}>Create user</Button>
      </form>
    </Dialog>
  );
}

/** A strong password without look-alike characters (0/O, 1/l/I). */
function generatePassword(length = 14): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}

function ResetPasswordDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const [pw, setPw] = useState(""), [confirm, setConfirm] = useState(""), [generated, setGenerated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    if (pw.length < 8) { setError("The password must be at least 8 characters."); return; }
    if (pw !== confirm) { setError("The passwords do not match."); return; }
    setBusy(true);
    try {
      await apiFetch(`/auth/users/${user.id}/password`, { method: "PATCH", body: JSON.stringify({ new_password: pw }) });
      toast(`Password reset for ${user.full_name}. Share it with them privately.`, "success"); onClose();
    } catch (err) { setError(errText(err)); }
    finally { setBusy(false); }
  }
  return (
    <Dialog title="Reset password" onClose={onClose}
      subtitle={<>For {user.full_name} ({user.email}). They are signed out everywhere and can change it after signing in.</>}>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label className="ws-field">
          <span style={{ display: "flex", justifyContent: "space-between" }}><span className="atlas-label">New password</span>
            <button type="button" className="ws-linkbtn" onClick={() => { const g = generatePassword(); setPw(g); setConfirm(g); setGenerated(g); }}>Generate</button></span>
          <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={pw} required minLength={8} autoComplete="new-password"
            onChange={e => { setPw(e.target.value); setGenerated(null); }} />
        </label>
        <label className="ws-field"><span className="atlas-label">Confirm new password</span>
          <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={confirm} required autoComplete="new-password"
            onChange={e => { setConfirm(e.target.value); setGenerated(null); }} /></label>
        {generated && (
          <div className="ws-note" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0 }}>Generated: <code className="atlas-mono" style={{ wordBreak: "break-all" }}>{generated}</code></span>
            <Button size="sm" icon={Copy} onClick={() => navigator.clipboard?.writeText(generated).then(() => toast("Password copied.", "success"), () => toast("Clipboard unavailable.", "warning"))}>Copy</Button>
          </div>
        )}
        {error && <div role="alert" className="ws-alert">{error}</div>}
        <Button type="submit" variant="primary" loading={busy}>Reset password</Button>
      </form>
    </Dialog>
  );
}

// ── Forecast model ──────────────────────────────────────────────────────────

type Metric = { n?: number; mae: number | null; rmse: number | null; r2: number | null; mape: number | null };
interface Evaluation {
  mae: number; rmse: number; r2: number; mape: number;
  training_samples: number; val_samples: number; test_samples?: number; epochs_run: number;
  one_step?: { model: Metric; naive_last_week: Metric; seasonal_naive_13: Metric; moving_average_12: Metric };
  multi_step?: { horizon_weeks: number; origins: number; forecasts: number; model: Metric; naive_last_week: Metric; seasonal_naive_13: Metric; moving_average_12: Metric };
}
interface Job {
  id: number; status: string; trigger: string; reason: string | null; change_count: number; requested_by: string | null;
  requested_at: string | null; last_change_at: string | null; started_at: string | null; finished_at: string | null;
  model_version: string | null; error: string | null;
}
interface TrainingStatus {
  status: "idle" | "pending" | "training" | "completed" | "failed"; metrics: Evaluation | null; error: string | null;
  finished_at: string | null; model_version: string | null;
  active_model: { version: string; source: string; trained_at: string | null; data_cutoff_date?: string | null; note?: string } | null;
  current_job: Job | null; pending_job: Job | null; last_finished_job: Job | null; recent_jobs: Job[];
  auto_retraining: { enabled: boolean; debounce_seconds: number; mode: string; scheduler: string; executor?: "inprocess" | "worker";
    worker?: { worker_id: string; state: string; online: boolean; seconds_since_heartbeat: number; current_job_id: number | null } | null };
}
const STATUS_TEXT: Record<string, string> = {
  idle: "Idle", pending: "Retraining scheduled", training: "Training in progress", completed: "Training complete", failed: "Training failed",
};

function ModelSection() {
  const [s, setS] = useState<TrainingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [now, setNow] = useState(Date.now());
  const fetchStatus = useCallback(async () => {
    try { setS(await apiFetch<TrainingStatus>("/forecast/training-status")); setError(null); } catch (e) { setError(errText(e)); }
  }, []);
  const active = s?.status === "pending" || s?.status === "training";
  // Poll quickly while a job is queued or running, slowly otherwise (other users may trigger retraining).
  useEffect(() => { void fetchStatus(); const id = setInterval(fetchStatus, active ? 2000 : 10000); return () => clearInterval(id); }, [fetchStatus, active]);
  useEffect(() => { if (!active) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [active]);

  async function train() {
    setStarting(true);
    try {
      const r = await apiFetch<{ status: string }>("/forecast/train", { method: "POST" });
      toast(r?.status === "queued" ? "Retraining queued for the worker." : "Retraining started.", "info");
      await fetchStatus();
    } catch (e) { toast(errText(e), "error"); }
    finally { setStarting(false); }
  }

  if (error && !s) return <div style={{ padding: 16 }}><ErrorState message={error} onRetry={() => void fetchStatus()} /></div>;
  if (!s) return <div style={{ padding: 16 }}><Skeleton height={220} /></div>;
  const ev = s.metrics;
  const dueAt = s.pending_job?.last_change_at
    ? new Date(s.pending_job.last_change_at).getTime() + s.auto_retraining.debounce_seconds * 1000 : null;
  const pendingIn = dueAt != null ? Math.ceil((dueAt - now) / 1000) : null;
  const w = s.auto_retraining.worker;
  const runner = s.auto_retraining.executor === "worker" ? "the retraining worker" : "the API server";
  // A scheduled job past its start time is overdue: say since when and what it waits for, never "starts in 0 s".
  const pendingText = !s.pending_job ? null
    : s.pending_job.trigger === "manual" ? "starting now"
    : pendingIn == null ? null
    : pendingIn > 0 ? `starts in about ${pendingIn} s unless more changes arrive`
    : `due since ${fmtTime(new Date(dueAt!).toISOString())}, waiting for ${runner} to start it`;
  const overdue = s.status === "pending" && s.pending_job?.trigger !== "manual" && pendingIn != null && pendingIn <= 0;

  return (
    <>
      <section className="ws-section" aria-label="LSTM forecast model">
        <div className="ws-section__head">
          <div>
            <SectionLabel as="h2">LSTM forecast model</SectionLabel>
            <div className="t-meta" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="status-chip__dot" style={{ background: s.auto_retraining.enabled ? "var(--atlas-fresh)" : "var(--atlas-muted)" }} aria-hidden />
              {s.auto_retraining.enabled ? "Automatic retraining on" : "Automatic retraining off"}
              <InfoTip label="About retraining">
                {s.auto_retraining.enabled
                  ? `Data changes are collected for ${s.auto_retraining.debounce_seconds} s, then the model is retrained from scratch (batch retraining, not online learning).`
                  : "Use Retrain now to update the model."}
              </InfoTip>
            </div>
          </div>
          <Button variant="primary" icon={RefreshCw} loading={starting || s.status === "training"} disabled={s.status === "training"} onClick={() => void train()}>
            {retrainLabel(s.status)}
          </Button>
        </div>
        <dl className="ws-dl" style={{ gridTemplateColumns: "150px 1fr" }}>
          <dt className="atlas-label">Status</dt>
          <dd>
            <strong>{STATUS_TEXT[s.status]}</strong>
            {s.status === "pending" && s.pending_job && <> · {s.pending_job.change_count} change{s.pending_job.change_count !== 1 ? "s" : ""} ({s.pending_job.reason})
              {pendingText ? `, ${pendingText}` : ""}</>}
            {s.status === "training" && s.current_job && <> · job #{s.current_job.id}, started {fmtTime(s.current_job.started_at)}</>}
            {s.status === "completed" && s.last_finished_job && <> · {s.last_finished_job.model_version} activated {fmtTime(s.finished_at)}</>}
            {s.status === "failed" && <> · {s.error}{s.model_version ? `; previous model ${s.model_version} is still active` : ""}</>}
          </dd>
          <dt className="atlas-label" style={{ display: "flex", alignItems: "center", gap: 4 }}>Active model{s.active_model?.note && <InfoTip label="About the active model">{s.active_model.note}</InfoTip>}</dt>
          <dd>{s.active_model ? <><span className="atlas-mono">{s.active_model.version}</span>
            {s.active_model.trained_at ? <> · trained {fmtTime(s.active_model.trained_at)}</> : <> · training date not recorded</>}
            {s.active_model.data_cutoff_date && <> · data through {fmtDate(s.active_model.data_cutoff_date)}</>}</> : "No trained model yet"}</dd>
          <dt className="atlas-label">Runs on</dt>
          <dd>{s.auto_retraining.executor === "worker"
            ? <>Separate retraining worker: <strong>{w?.online ? "online" : "offline"}</strong>{w && <> · {w.state}{w.current_job_id ? ` job #${w.current_job_id}` : ""} · last heartbeat {Math.round(w.seconds_since_heartbeat)} s ago</>}</>
            : "The API server (in-process)"}</dd>
        </dl>
        <p className="t-meta" style={{ margin: "8px 0 0" }}>{RETRAIN_NOTE}</p>
        {overdue && !(s.auto_retraining.executor === "worker" && !w?.online) && (
          <div className="ws-note" role="status" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ flex: "1 1 260px" }}>This retraining job is past its start time and has not started. Start it now instead of waiting for {runner}.</span>
            <Button size="sm" icon={RefreshCw} loading={starting} onClick={() => void train()}>Start now</Button>
          </div>
        )}
        {s.auto_retraining.executor === "worker" && !w?.online && (
          <div className="ws-note">Queued jobs are kept in the database and start as soon as a worker runs (<code className="atlas-mono">python -m scripts.retrain_worker</code>).</div>
        )}
      </section>

      {!ev && (
        <section className="ws-section" aria-label="Held-out evaluation">
          <SectionLabel as="h2">Held-out evaluation of the active model</SectionLabel>
          <p className="t-meta" style={{ margin: 0 }}>
            {s.active_model ? "No held-out evaluation is stored for the active model. The next completed retraining stores one." : "No trained model yet, so there is nothing to evaluate. Retrain now to train one."}
          </p>
        </section>
      )}
      {ev && (
        <section className="ws-section" aria-label="Held-out evaluation">
          <SectionLabel as="h2">Held-out evaluation of the active model
            <InfoTip label="About these metrics">
              Train / val / test: {ev.training_samples} / {ev.val_samples} / {ev.test_samples ?? "—"} samples; {ev.epochs_run} epochs with early stopping on the
              validation window. Metrics describe performance on the current dataset; with synthetic data they do not establish real-world accuracy.
            </InfoTip>
          </SectionLabel>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))", gap: 16 }}>
            <MetricTable title="1 week ahead, held-out test weeks"
              note={`${ev.test_samples ?? "?"} establishment-weeks never seen in training · litres per establishment-week`}
              rows={[["LSTM", ev.one_step?.model ?? { mae: ev.mae, rmse: ev.rmse, r2: ev.r2, mape: ev.mape }, true],
                     ["Naive (last week)", ev.one_step?.naive_last_week], ["Seasonal naive (same week, one quarter earlier)", ev.one_step?.seasonal_naive_13],
                     ["12-week moving average", ev.one_step?.moving_average_12]]} />
            {/* Forecast weeks 1–13 per step (the model's horizon); see docs/forecasting.md. */}
            {ev.multi_step && <BacktestPanel multi={ev.multi_step} />}
          </div>
        </section>
      )}

      {s.recent_jobs.length > 0 && (
        <section className="ws-section" aria-label="Recent retraining jobs" style={{ borderBottom: 0 }}>
          <SectionLabel as="h2" className="table-title">Recent retraining jobs</SectionLabel>
          <DataTable caption="Recent retraining jobs" columnsMenu={false} rows={s.recent_jobs} rowId={j => j.id}
            columns={[
              { key: "id", header: "Job", width: 72, render: j => <span className="atlas-mono">#{j.id}</span> },
              { key: "status", header: "Status", width: 120,
                render: j => <StatusDot color={j.status === "failed" ? "#A8423A" : j.status === "succeeded" || j.status === "completed" ? "#18794E" : "#84918A"} label={j.status} showLabel /> },
              { key: "trigger", header: "Trigger", width: 160, render: j => `${j.trigger}${j.change_count > 1 ? ` · ${j.change_count} changes` : ""}` },
              { key: "reason", header: "Reason", minWidth: 200, render: j => <span className="atlas-soft">{j.reason}</span> },
              { key: "time", header: "Time", width: 160, render: j => fmtTime(j.finished_at ?? j.started_at ?? j.requested_at) },
              { key: "result", header: "Result", minWidth: 180,
                render: j => <span className={`dt-ellipsis ${j.model_version ? "atlas-mono" : "atlas-soft"}`} title={j.error ?? j.model_version ?? ""}>{j.model_version ?? j.error ?? ""}</span> },
            ] as Column<Job>[]} />
        </section>
      )}
    </>
  );
}

function MetricTable({ title, note, rows }: { title: string; note: string; rows: [string, Metric | undefined, boolean?][] }) {
  const cell = (v: number | null | undefined, d: number, unit = "") => (v == null ? "—" : `${fmt(v, d)}${unit}`);
  return (
    <div>
      <div className="t-item table-title" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
        {title}<InfoTip label={`About ${title}`}>{note}</InfoTip>
      </div>
      <table className="ws-metrics" aria-label={title}>
        <thead><tr><MTh label="Method" align="left" /><MTh label="MAE" unit="L" /><MTh label="RMSE" unit="L" /><MTh label="R²" /><MTh label="MAPE" unit="%" /></tr></thead>
        <tbody>{rows.filter(r => r[1]).map(([label, m, hi]) => (
          <tr key={label} data-hi={!!hi}><td data-align="left">{label}</td><td>{cell(m!.mae, 2)}</td><td>{cell(m!.rmse, 2)}</td><td>{cell(m!.r2, 3)}</td><td>{cell(m!.mape, 1)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

// ── Audit log ───────────────────────────────────────────────────────────────

function AuditSection() {
  const [filter, setFilter] = useState("");
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AuditEntry | null>(null);
  const load = useCallback(async (f: string) => {
    setRows(null); setError(null);
    try { setRows(await apiFetch<AuditEntry[]>(f ? `/auth/audit-logs?resource_type=${f}` : "/auth/audit-logs")); }
    catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(filter); }, [load, filter]);

  return (
    <section className="ws-section" aria-label="Audit log" style={{ borderBottom: 0 }}>
      <div className="ws-section__head">
        <div>
          <SectionLabel as="h2">Audit log <InfoTip label="About the audit log">Recent write operations across the system.</InfoTip></SectionLabel>

        </div>
        <Button size="sm" icon={FileDown} disabled={!rows?.length}
          onClick={() => rows && downloadCSV(rows.map(a => ({ id: a.id, user: a.user_email, action: a.action, resource: a.resource_type, resource_id: a.resource_id ?? "", details: a.details ?? "", time: a.created_at })), "audit-log.csv")}>CSV</Button>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label="Filter by resource">
        <Chip selected={filter === ""} onClick={() => setFilter("")}>All</Chip>
        {Object.entries(RESOURCE_LABEL).map(([k, v]) => <Chip key={k} selected={filter === k} onClick={() => setFilter(f => (f === k ? "" : k))}>{v}</Chip>)}
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load(filter)} />
        : !rows ? <Skeleton height={200} />
        : !rows.length ? <EmptyState title="No audit entries">Nothing has been recorded for this filter.</EmptyState>
        : (
          <DataTable caption="Audit entries" columnsMenu={false} rows={rows} rowId={a => a.id} maxHeight="calc(100vh - 330px)"
            columns={[
              { key: "time", header: "Time", width: 200, sortValue: a => a.created_at, render: a => fmtTime(a.created_at) },
              { key: "user", header: "User", minWidth: 200, sortValue: a => a.user_email, render: a => a.user_email },
              { key: "action", header: "Action", width: 104, sortValue: a => a.action,
                render: a => a.action === "delete" ? <StatusDot color="#A8423A" label={a.action} showLabel /> : a.action },
              { key: "resource", header: "Resource", width: 140, sortValue: a => a.resource_type, render: a => RESOURCE_LABEL[a.resource_type] ?? a.resource_type },
              { key: "rid", header: "ID", numeric: true, width: 72, render: a => a.resource_id ?? "—" },
              { key: "details", header: "Details", minWidth: 240,
                render: a => a.details && a.details.length > 60
                  ? <button type="button" className="ws-linkbtn dt-ellipsis" onClick={() => setDetail(a)} title="Show the full details">{a.details}</button>
                  : a.details ?? "—" },
            ] as Column<AuditEntry>[]} />
        )}
      {detail && (
        <Dialog title={`Audit entry #${detail.id}`} subtitle={fmtTime(detail.created_at)} onClose={() => setDetail(null)} width={520}>
          <dl className="ws-dl" style={{ gridTemplateColumns: "90px 1fr" }}>
            <dt className="atlas-label">User</dt><dd>{detail.user_email}</dd>
            <dt className="atlas-label">Action</dt><dd>{detail.action}</dd>
            <dt className="atlas-label">Resource</dt><dd>{RESOURCE_LABEL[detail.resource_type] ?? detail.resource_type}{detail.resource_id != null ? ` #${detail.resource_id}` : ""}</dd>
          </dl>
          <pre className="atlas-mono" style={{ margin: 0, padding: 10, background: "var(--atlas-surface-alt)", border: "1px solid var(--atlas-line)", borderRadius: 6,
            whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 260, overflow: "auto", fontSize: 12 }}>{detail.details ?? "—"}</pre>
        </Dialog>
      )}
    </section>
  );
}
