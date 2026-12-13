"use client";

/**
 * Small external stores for values that change often (cursor position, map
 * view) or are app-wide (API and road-routing health). Kept out of React
 * context so a mouse move only re-renders the status bar, not the workspace.
 */
import { useEffect, useSyncExternalStore } from "react";
import { API_BASE } from "@/lib/api";
import { getRoutingHealth, subscribeRoutingHealth } from "@/lib/routing/routing-health";

function createStore<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => { value = v; subs.forEach(s => s()); },
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

// ── Cursor and view ──────────────────────────────────────────────────────────

export const cursorStore = createStore<{ lat: number; lng: number } | null>(null);
export interface MapView { lat: number; lng: number; zoom: number; metersPerPixel: number }
export const viewStore = createStore<MapView | null>(null);

export const useCursor = () => useSyncExternalStore(cursorStore.subscribe, cursorStore.get, () => null);
export const useMapView = () => useSyncExternalStore(viewStore.subscribe, viewStore.get, () => null);

/** Ground resolution of web-mercator tiles at a latitude and zoom (m / px). */
export function metersPerPixel(lat: number, zoom: number): number {
  return (156_543.033_92 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

/** Representative map scale "1:N" assuming a 96 dpi screen (0.2646 mm per px). */
export function scaleDenominator(mpp: number): number {
  return mpp / 0.000_264_6;
}

// ── API health (existing GET /health) ────────────────────────────────────────

export type Health = { state: "unknown" | "ok" | "down"; checkedAt: number | null; detail?: string };
const apiHealth = createStore<Health>({ state: "unknown", checkedAt: null });
let healthTimer: number | null = null;
let healthUsers = 0;

async function pingApi() {
  try {
    const r = await fetch(`${API_BASE}/health`, { cache: "no-store" });
    apiHealth.set({ state: r.ok ? "ok" : "down", checkedAt: Date.now(), detail: r.ok ? undefined : `HTTP ${r.status}` });
  } catch {
    apiHealth.set({ state: "down", checkedAt: Date.now(), detail: "unreachable" });
  }
}

/** Live API health: pinged on mount and every 60 s while any component uses it. */
export function useApiHealth(): Health {
  useEffect(() => {
    healthUsers++;
    if (healthUsers === 1) {
      void pingApi();
      healthTimer = window.setInterval(pingApi, 60_000);
    }
    return () => {
      healthUsers--;
      if (healthUsers === 0 && healthTimer) { window.clearInterval(healthTimer); healthTimer = null; }
    };
  }, []);
  return useSyncExternalStore(apiHealth.subscribe, apiHealth.get, () => apiHealth.get());
}

// ── Road routing health (from the last routing response; no extra request) ──

export type { RoutingHealth } from "@/lib/routing/routing-health";
export const useRoutingHealth = () =>
  useSyncExternalStore(subscribeRoutingHealth, getRoutingHealth, getRoutingHealth);
