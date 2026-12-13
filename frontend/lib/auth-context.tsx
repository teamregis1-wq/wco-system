"use client";

import {
  createContext, useContext, useEffect, useState,
  useCallback, type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { API_BASE, getToken, clearToken, setToken } from "@/lib/api";

// ── Types ─────────────────────────────────────────────────────────────────────

export type Role = "admin" | "researcher" | "viewer" | "collector";
/**
 * Generic actions plus named permissions. The named ones mirror
 * backend/app/core/constants.py PERMISSIONS (the server enforces them).
 */
export type Action = "read" | "edit" | "delete" | "admin" | "collector_ranking" | "route_save"
  | "location_share" | "location_view";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
}

interface AuthCtx {
  user:    User | null;
  loading: boolean;
  signIn:  (email: string, password: string) => Promise<void>;
  signOut: () => void;
  can:     (action: Action) => boolean;
}

// ── Permission table ──────────────────────────────────────────────────────────

const PERMISSIONS: Record<Role, Action[]> = {
  admin:      ["read", "edit", "delete", "admin", "collector_ranking", "route_save", "location_share", "location_view"],
  researcher: ["read", "edit", "collector_ranking", "route_save", "location_share"],
  viewer:     ["read"],
  collector:  ["read", "collector_ranking", "route_save", "location_share"],
};

// ── Context ───────────────────────────────────────────────────────────────────

const AuthContext = createContext<AuthCtx>({
  user: null, loading: true,
  signIn: async () => {}, signOut: () => {}, can: () => false,
});


export function AuthProvider({ children }: { children: ReactNode }) {
  const [user,    setUser]    = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Rehydrate session from saved token on mount
  useEffect(() => {
    const token = getToken();
    if (!token) { setLoading(false); return; }

    fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(r => { if (!r.ok) throw new Error("expired"); return r.json(); })
      .then((u: User) => setUser(u))
      .catch(() => { clearToken(); setUser(null); })
      .finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const body = new URLSearchParams({ username: email, password });
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
    } catch {
      throw new Error("Cannot reach the server. Make sure the backend is running.");
    }
    if (res.status === 401) throw new Error("Incorrect email or password.");
    if (!res.ok) {
      // Surface the server's own explanation (e.g. "Database unavailable")
      // rather than a bare status code.
      const detail = await res.json().then(d => d?.detail).catch(() => null);
      throw new Error(detail ?? `Login failed (${res.status}).`);
    }
    const { access_token, user: loginUser } =
      await res.json() as { access_token: string; user?: User };
    setToken(access_token);
    // A new sign-in starts with the Overview's "Changes & next" panel open again, so a panel
    // closed in an earlier session (useFold key atlas.fold.<id>) never hides it from the next person.
    try { localStorage.removeItem("atlas.fold.overview-next"); } catch { /* ignore */ }

    // The login response includes the user; only fall back to /auth/me if absent.
    if (loginUser) {
      setUser(loginUser);
      return;
    }
    const meRes = await fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!meRes.ok) { clearToken(); throw new Error("Session error. Please try again."); }
    const me: User = await meRes.json();
    setUser(me);
  }, []);

  const signOut = useCallback(() => {
    clearToken();
    setUser(null);
    router.push("/");
  }, [router]);

  const can = useCallback((action: Action): boolean => {
    if (!user) return false;
    return PERMISSIONS[user.role]?.includes(action) ?? false;
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
