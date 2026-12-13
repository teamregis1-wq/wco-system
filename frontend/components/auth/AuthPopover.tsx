"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { API_BASE } from "@/lib/api";
import PasswordInput from "@/components/auth/PasswordInput";

type Tab = "signin" | "register";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Which edge of the trigger the card lines up with (default: right). */
  align?: "left" | "right";
}

/**
 * Login / sign-up popover anchored below the landing page's Sign In button.
 * Render inside a `position: relative` container — the card positions itself
 * at top-right with an arrow pointing up at the trigger.
 */
export default function AuthPopover({ open, onClose, align = "right" }: Props) {
  const [tab, setTab] = useState<Tab>("signin");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* Click-outside catcher */}
      <div style={P.backdrop} onClick={onClose} />

      <div className="wco-auth-pop" style={align === "left" ? { ...P.card, right: "auto", left: 0, maxWidth: "calc(100vw - 24px)" } : P.card} role="dialog" aria-label="Sign in or create an account">
        <style>{`
          @keyframes wco-pop-in {
            from { opacity: 0; transform: translateY(-4px); }
            to   { opacity: 1; transform: none; }
          }
          .wco-auth-pop { animation: wco-pop-in 0.16s ease-out; transform-origin: top right; }
          @media (prefers-reduced-motion: reduce) { .wco-auth-pop { animation: none; } }
        `}</style>
        <div style={align === "left" ? { ...P.arrow, right: "auto", left: 28 } : P.arrow} />

        {/* Tab switcher */}
        <div style={P.tabs}>
          <button
            onClick={() => { setTab("signin"); setNotice(null); }}
            style={{ ...P.tabBtn, ...(tab === "signin" ? P.tabActive : P.tabInactive) }}
          >
            Sign In
          </button>
          <button
            onClick={() => { setTab("register"); setNotice(null); }}
            style={{ ...P.tabBtn, ...(tab === "register" ? P.tabActive : P.tabInactive) }}
          >
            Create Account
          </button>
        </div>

        {notice && <div style={P.noticeBox}>{notice}</div>}

        {tab === "signin"
          ? <SignInForm />
          : <RegisterForm onRegistered={() => { setTab("signin"); setNotice("Account created — sign in below."); }} />
        }
      </div>
    </>
  );
}

// ── Sign In ───────────────────────────────────────────────────────────────────

function SignInForm() {
  const { signIn } = useAuth();
  const router = useRouter();
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState<string | null>(null);
  const [busy,     setBusy]     = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email, password);
      router.push("/map");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label style={P.label}>Email address</label>
      <input style={P.input} type="email" value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="you@example.com" autoComplete="email" required autoFocus />

      <label style={{ ...P.label, marginTop: 12 }}>Password</label>
      <PasswordInput style={P.input} value={password}
        onChange={e => setPassword(e.target.value)}
        placeholder="••••••••" autoComplete="current-password" required />

      {error && <div style={P.errorBox}>{error}</div>}

      <button type="submit" disabled={busy} style={{ ...P.primaryBtn, opacity: busy ? 0.7 : 1 }}>
        {busy ? "Signing in…" : "Sign In"}
      </button>

    </form>
  );
}

// ── Register ──────────────────────────────────────────────────────────────────

function RegisterForm({ onRegistered }: { onRegistered: () => void }) {
  const [fullName, setFullName] = useState("");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [confirm,  setConfirm]  = useState("");
  const [error,    setError]    = useState<string | null>(null);
  const [busy,     setBusy]     = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirm)   { setError("Passwords do not match."); return; }
    if (password.length < 8)    { setError("Password must be at least 8 characters."); return; }

    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, full_name: fullName, password, role: "viewer" }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail ?? "Registration failed.");
      }
      onRegistered();
    } catch (err) {
      setError(String(err).replace("Error: ", ""));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label style={P.label}>Full name</label>
      <input style={P.input} value={fullName}
        onChange={e => setFullName(e.target.value)}
        placeholder="e.g. Maria Santos" required autoFocus />

      <label style={{ ...P.label, marginTop: 12 }}>Email address</label>
      <input style={P.input} type="email" value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="you@example.com" autoComplete="email" required />

      <label style={{ ...P.label, marginTop: 12 }}>Password</label>
      <PasswordInput style={P.input} value={password}
        onChange={e => setPassword(e.target.value)}
        placeholder="Min. 8 characters" autoComplete="new-password" required />

      <label style={{ ...P.label, marginTop: 12 }}>Confirm password</label>
      <PasswordInput style={P.input} value={confirm}
        onChange={e => setConfirm(e.target.value)}
        placeholder="Repeat password" autoComplete="new-password" required />


      {error && <div style={P.errorBox}>{error}</div>}

      <button type="submit" disabled={busy} style={{ ...P.primaryBtn, opacity: busy ? 0.7 : 1 }}>
        {busy ? "Creating account…" : "Create Account"}
      </button>
    </form>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const P: Record<string, React.CSSProperties> = {
  backdrop: { position: "fixed", inset: 0, zIndex: 900, background: "transparent" },
  card: {
    position: "absolute", top: "calc(100% + 14px)", right: 0, zIndex: 901,
    width: 340, background: "white", borderRadius: 10, padding: "16px 18px 18px", border: "1px solid #E5ECE7",
    boxShadow: "0 6px 20px rgba(18,61,50,0.16)", fontFamily: "var(--atlas-font-sans), system-ui, sans-serif",
    color: "#202A25", textAlign: "left",
  },
  arrow: {
    position: "absolute", top: -7, right: 28, width: 14, height: 14,
    background: "white", transform: "rotate(45deg)",
    borderRadius: 2, boxShadow: "-2px -2px 4px rgba(0,0,0,0.05)",
  },
  tabs: {
    display: "flex", background: "#F9FBFA", border: "1px solid #E5ECE7",
    borderRadius: 6, padding: 3, marginBottom: 14, gap: 3,
  },
  tabBtn: {
    flex: 1, padding: "8px 0", minHeight: 36, borderRadius: 5, border: "none",
    fontSize: 13, fontWeight: 600, cursor: "pointer",
    fontFamily: "inherit",
  },
  tabActive:   { background: "#DDF3E5", color: "#123D32" },
  tabInactive: { background: "transparent", color: "#4F5D55" },
  noticeBox: {
    marginBottom: 12, padding: "9px 12px",
    background: "#DDF3E5", border: "1px solid #B9D9C6",
    borderRadius: 6, fontSize: 12.5, color: "#123D32",
  },
  label: { display: "block", fontSize: 12, fontWeight: 600, color: "#4F5D55", marginBottom: 4, letterSpacing: "0.06em", textTransform: "uppercase" },
  input: {
    width: "100%", padding: "9px 12px", borderRadius: 6, minHeight: 40,
    border: "1px solid #CBD6CF", fontSize: 14, outline: "none",
    boxSizing: "border-box", color: "#202A25", fontFamily: "inherit",
  },
  errorBox: {
    marginTop: 10, padding: "9px 12px",
    background: "#FCEEEB", border: "1px solid #EFC2B8",
    borderRadius: 6, fontSize: 12.5, color: "#8A2F25",
  },
  primaryBtn: {
    marginTop: 14, width: "100%", padding: 11,
    borderRadius: 6, border: "none", minHeight: 42,
    background: "#18794E",
    color: "white", fontWeight: 600, fontSize: 14, cursor: "pointer",
    fontFamily: "inherit",
  },
};
