"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A key figure that settles in when it changes (a filter, a week, a target), so the eye catches what moved.
 * Never on first show: opening or unfolding a panel replays nothing. Compared with the previous value (not
 * "first render"), so a StrictMode double effect stays still too. Reduced motion: a short fade, no rise.
 */
export function SettleValue({ value }: { value: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const sig = typeof value === "string" || typeof value === "number" ? String(value) : null;
  const prev = useRef(sig);
  useEffect(() => {
    if (prev.current === sig) return;
    prev.current = sig;
    const el = ref.current;
    if (!el || sig === null || typeof el.animate !== "function") return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.animate(still ? [{ opacity: 0.35, offset: 0 }] : [{ opacity: 0, transform: "translateY(6px)", offset: 0 }],
      { duration: still ? 140 : 380, easing: still ? "linear" : "cubic-bezier(0.16, 1, 0.3, 1)" });
  }, [sig]);
  return <span className="atlas-mono" ref={ref}>{value}</span>;
}
