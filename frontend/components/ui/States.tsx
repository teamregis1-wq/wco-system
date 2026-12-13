"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ICON } from "@/components/ui/icon";

/** The empty-state mark: an empty oil drop (the ATLAS mark) waiting on a quiet stretch of map. Drawn, not an icon font;
 *  the drop settles once when the state appears (styles/motion.css), never loops. */
function EmptyMark() {
  return (
    <svg className="atlas-state__mark" width="64" height="44" viewBox="0 0 64 44" aria-hidden="true" focusable="false">
      <path d="M2 33c12-7 20 6 32-2s20-7 28-2" fill="none" stroke="var(--atlas-grove-300)" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="0.5 5" />
      <path d="M4 41c14-5 26 3 40-2s16-2 18-1" fill="none" stroke="var(--atlas-grove-200)" strokeWidth="1.75" strokeLinecap="round" />
      <ellipse className="atlas-state__shadow" cx="32" cy="34.5" rx="7" ry="1.8" fill="var(--atlas-grove-200)" />
      <path className="atlas-state__drop" d="M32 5c0 0-8.5 10.2-8.5 16.3a8.5 8.5 0 0 0 17 0C40.5 15.2 32 5 32 5z"
        fill="var(--atlas-grove-50)" stroke="var(--atlas-grove-600)" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M28.2 22.2a3.9 3.9 0 0 0 3.8 3.6" fill="none" stroke="var(--atlas-grove-400)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Nothing to show yet: say why, and offer the next step. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="atlas-state atlas-state--empty" role="status">
      <EmptyMark />
      <div className="atlas-state__title">{title}</div>
      {children && <div className="atlas-state__body">{children}</div>}
      {action}
    </div>
  );
}

/** Something failed: show the server's message and a retry. */
export function ErrorState({ title = "Could not load", message, onRetry }: { title?: string; message: string; onRetry?: () => void }) {
  return (
    <div className="atlas-state atlas-state--error" role="alert">
      <div className="atlas-state__title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <AlertTriangle size={ICON.md} strokeWidth={ICON.stroke} aria-hidden /> {title}
      </div>
      <div className="atlas-state__body">{message}</div>
      {onRetry && <Button size="sm" icon={RotateCw} onClick={onRetry}>Retry</Button>}
    </div>
  );
}

/** Loading: a labelled spinner plus skeleton rows shaped like the content that is coming. */
export function LoadingState({ label = "Loading", rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="atlas-state" role="status" aria-live="polite" aria-busy="true">
      <div className="atlas-state__title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Loader2 size={ICON.md} strokeWidth={ICON.stroke} className="atlas-spin" aria-hidden /> {label}
      </div>
      <div style={{ display: "grid", gap: 8, width: "100%" }} aria-hidden>
        {Array.from({ length: rows }, (_, i) => <span key={i} className="atlas-skel" style={{ height: 12, width: `${92 - i * 14}%` }} />)}
      </div>
    </div>
  );
}