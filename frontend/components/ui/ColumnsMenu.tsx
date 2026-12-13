"use client";

/**
 * Column visibility for tables (Design Update 2): at most 6 columns by default;
 * the rest are switched on from a "Columns" menu. The choice is remembered per
 * table in this browser (localStorage "atlas.cols.<id>").
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Columns3 } from "lucide-react";

export const DEFAULT_MAX_COLUMNS = 6;

export interface ColumnChoice { key: string; label: string; /** Never hidden (e.g. the name). */ locked?: boolean; defaultHidden?: boolean }

const storeKey = (id: string) => `atlas.cols.${id}`;

/** Visible column keys: stored choice, else the first 6 that are not defaultHidden. */
export function useColumnVisibility(id: string, cols: ColumnChoice[], max = DEFAULT_MAX_COLUMNS) {
  const defaults = useCallback(() => {
    const on = cols.filter(c => c.locked || !c.defaultHidden).map(c => c.key);
    return new Set(on.slice(0, Math.max(max, cols.filter(c => c.locked).length)));
  }, [cols, max]);
  const [visible, setVisible] = useState<Set<string>>(defaults);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    try {
      const raw = localStorage.getItem(storeKey(id));
      if (raw) {
        const keys = (JSON.parse(raw) as string[]).filter(k => cols.some(c => c.key === k));
        if (keys.length) setVisible(new Set([...keys, ...cols.filter(c => c.locked).map(c => c.key)]));
      }
    } catch { /* ignore */ }
  }, [id, cols]);

  const toggle = useCallback((key: string) => {
    setVisible(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      try { localStorage.setItem(storeKey(id), JSON.stringify(Array.from(next))); } catch { /* ignore */ }
      return next;
    });
  }, [id]);

  const reset = useCallback(() => {
    try { localStorage.removeItem(storeKey(id)); } catch { /* ignore */ }
    setVisible(defaults());
  }, [id, defaults]);

  return { visible, toggle, reset, isOn: (key: string) => visible.has(key) };
}

export function ColumnsMenu({ cols, visible, onToggle, onReset }: {
  cols: ColumnChoice[]; visible: Set<string>; onToggle: (key: string) => void; onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const shown = cols.filter(c => visible.has(c.key)).length;
  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button type="button" className="atlas-btn atlas-btn--sm" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Columns3 size={14} strokeWidth={1.75} aria-hidden /> Columns <span className="t-mono-sm atlas-soft">{shown}/{cols.length}</span>
      </button>
      {open && (
        <div className="ws-pop atlas" role="group" aria-label="Visible columns"
          style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 30, minWidth: 220, padding: 8, display: "grid", gap: 2 }}>
          {cols.map(c => (
            <label key={c.key} className="ws-legend-row" style={{ cursor: c.locked ? "default" : "pointer", opacity: c.locked ? 0.6 : 1 }}>
              <input type="checkbox" checked={visible.has(c.key)} disabled={c.locked} onChange={() => onToggle(c.key)} />
              <span>{c.label}</span>
            </label>
          ))}
          <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost" onClick={onReset} style={{ justifySelf: "start", marginTop: 4 }}>
            Default columns
          </button>
        </div>
      )}
    </div>
  );
}
