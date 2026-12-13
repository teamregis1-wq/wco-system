"use client";

import { useState } from "react";
import { API_BASE, getToken, setToken } from "@/lib/api";
import PasswordInput from "@/components/auth/PasswordInput";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";

/** Any signed-in user changes their own password (current password required). */
export default function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next,    setNext]    = useState("");
  const [confirm, setConfirm] = useState("");
  const [error,   setError]   = useState<string | null>(null);
  const [done,    setDone]    = useState(false);
  const [busy,    setBusy]    = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 8)    { setError("The new password must be at least 8 characters."); return; }
    if (next !== confirm)   { setError("The new passwords do not match."); return; }
    if (next === current)   { setError("The new password must be different from the current one."); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/auth/me/password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = typeof data.detail === "string" ? data.detail : null;
        throw new Error(detail ?? `Could not change the password (${res.status}).`);
      }
      // The old token stops working once the password changes; keep this session signed in.
      if (data.access_token) setToken(data.access_token);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="Change password" onClose={onClose} width={400}
      subtitle={done ? undefined : "Other devices signed in to this account will be signed out."}>
      {done ? (
        <>
          <p style={{ margin: 0 }}>Your password was updated. Any other devices signed in to this account have been signed out.</p>
          <Button variant="primary" onClick={onClose}>Done</Button>
        </>
      ) : (
        <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
          <label className="ws-field"><span className="atlas-label">Current password</span>
            <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={current} onChange={e => setCurrent(e.target.value)}
              autoComplete="current-password" required />
          </label>
          <label className="ws-field"><span className="atlas-label">New password</span>
            <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={next} onChange={e => setNext(e.target.value)}
              autoComplete="new-password" placeholder="At least 8 characters" required minLength={8} />
          </label>
          <label className="ws-field"><span className="atlas-label">Confirm new password</span>
            <PasswordInput className="ws-input" style={{ width: "100%", height: 34 }} value={confirm} onChange={e => setConfirm(e.target.value)}
              autoComplete="new-password" required />
          </label>
          {error && <div role="alert" className="ws-alert">{error}</div>}
          <Button type="submit" variant="primary" loading={busy}>Change password</Button>
        </form>
      )}
    </Dialog>
  );
}
