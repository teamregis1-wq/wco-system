"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
import { useAuth, type Action } from "@/lib/auth-context";

// ── ProtectedRoute ────────────────────────────────────────────────────────────
// Wrap any page that requires authentication.
// Optional `require` prop restricts to a specific action (e.g. "admin").

interface Props {
  children: ReactNode;
  require?: Action;
}

export default function ProtectedRoute({ children, require: requiredAction }: Props) {
  const { user, loading, can } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.push("/?signin=1");
  }, [user, loading, router]);

  if (loading) return <LoadingScreen />;
  if (!user)   return null; // redirect in progress

  if (requiredAction && !can(requiredAction)) {
    return <AccessDenied role={user.role} required={requiredAction} />;
  }

  return <>{children}</>;
}

// ── RoleGuard ─────────────────────────────────────────────────────────────────
// Conditionally render UI elements based on the user's permissions.
// Use anywhere inside a ProtectedRoute tree.
//
// Usage:
//   <RoleGuard action="edit"><button>Edit</button></RoleGuard>
//   <RoleGuard action="delete" fallback={<span>No access</span>}>…</RoleGuard>

interface GuardProps {
  action:    Action;
  children:  ReactNode;
  fallback?: ReactNode;
}

export function RoleGuard({ action, children, fallback }: GuardProps) {
  const { can } = useAuth();
  if (can(action)) return <>{children}</>;
  return fallback ? <>{fallback}</> : null;
}

// ── Loading and access-denied screens ─────────────────────────────────────────

const screen: React.CSSProperties = {
  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
  height: "100vh", gap: 12, background: "var(--atlas-bg)", textAlign: "center", padding: 24,
};

function LoadingScreen() {
  return (
    <div className="atlas" style={screen} role="status">
      <Loader2 size={28} strokeWidth={1.75} className="atlas-spin" aria-hidden style={{ color: "var(--atlas-emerald)" }} />
      <span className="atlas-soft">Checking your sign-in</span>
    </div>
  );
}

function AccessDenied({ role, required }: { role: string; required: Action }) {
  const router = useRouter();
  return (
    <div className="atlas" style={screen}>
      <Lock size={28} strokeWidth={1.75} aria-hidden style={{ color: "var(--atlas-ink-soft)" }} />
      <h2 className="atlas-h2">Access restricted</h2>
      <p className="atlas-soft" style={{ margin: 0 }}>
        This page needs the <strong>{required}</strong> permission. Your role is <strong>{role}</strong>.
      </p>
      <button type="button" className="atlas-btn" onClick={() => router.back()}>
        <ArrowLeft size={16} aria-hidden /> Go back
      </button>
    </div>
  );
}
