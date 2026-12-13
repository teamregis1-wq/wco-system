"use client";

/**
 * App-wide toasts: `toast(message, type, action?)` from anywhere, and one
 * <Toaster/> per page. Restyled to the ATLAS system: white card tinted by kind, a lucide icon, polite live
 * region, dismiss button. Errors stay longer (6 s) than other messages (3.5 s); a toast with an action stays
 * 3 s more. While the pointer or keyboard focus is on the stack the clocks stop, so a message being read (or
 * an action being reached) never disappears under the reader. A toast fades out instead of vanishing.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { ICON } from "@/components/ui/icon";

export type ToastType = "success" | "error" | "info" | "warning";

const EVENT = "wco:toast";
const EXIT_MS = 160;

/** Optional action button inside the toast (e.g. "View on map"). */
export interface ToastAction { label: string; onClick: () => void }

export function toast(message: string, type: ToastType = "success", action?: ToastAction) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, type, action } }));
}

const ICONS = { success: CheckCircle2, error: XCircle, info: Info, warning: AlertTriangle } as const;
const LIFETIME: Record<ToastType, number> = { success: 3500, info: 3500, warning: 5000, error: 6000 };

interface ToastItem { id: number; message: string; type: ToastType; action?: ToastAction; leaving?: boolean }

/** One toast's clock: counts down only while the stack is not paused. */
function useCountdown(ms: number, paused: boolean, onDone: () => void) {
  const left = useRef(ms);
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const t = window.setTimeout(onDone, Math.max(0, left.current));
    return () => { window.clearTimeout(t); left.current -= Date.now() - started; };
  }, [paused, onDone]);
}

function ToastCard({ t, paused, dismiss }: { t: ToastItem; paused: boolean; dismiss: (id: number) => void }) {
  const Icon = ICONS[t.type];
  const done = useCallback(() => dismiss(t.id), [dismiss, t.id]);
  useCountdown((LIFETIME[t.type] ?? 3500) + (t.action ? 3000 : 0), paused || !!t.leaving, done);
  return (
    <div className="atlas-toast" data-type={t.type} data-leaving={t.leaving ? "" : undefined} role={t.type === "error" ? "alert" : undefined}>
      <Icon size={ICON.md} strokeWidth={ICON.stroke} aria-hidden />
      <span>{t.message}</span>
      {t.action && (
        <button type="button" className="atlas-btn atlas-btn--sm atlas-toast__action"
          onClick={() => { t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>
      )}
      <button type="button" className="atlas-toast__close" aria-label="Dismiss notification" onClick={done}>
        <X size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden />
      </button>
    </div>
  );
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const counter = useRef(0);

  // Mark as leaving (fade), then remove.
  const dismiss = useCallback((id: number) => {
    setItems(prev => prev.map(t => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setItems(prev => prev.filter(t => t.id !== id)), EXIT_MS);
  }, []);

  useEffect(() => {
    function handler(e: Event) {
      const { message, type, action } = (e as CustomEvent).detail as { message: string; type: ToastType; action?: ToastAction };
      const id = ++counter.current;
      setItems(prev => [...prev.filter(t => !t.leaving).slice(-3), { id, message, type, action }]);      // at most 4 visible
    }
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
  }, []);

  // The stack empties: nothing can hold focus or the pointer any more.
  useEffect(() => { if (!items.length) { setHover(false); setFocus(false); } }, [items.length]);

  return (
    <div className="atlas atlas-toasts" role="status" aria-live="polite" aria-relevant="additions"
      onPointerEnter={e => { if (e.pointerType === "mouse") setHover(true); }} onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false); }}>
      {items.map(t => <ToastCard key={t.id} t={t} paused={hover || focus} dismiss={dismiss} />)}
    </div>
  );
}