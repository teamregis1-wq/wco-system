"use client";

/**
 * WAI-ARIA tabs with roving focus: ←/→ move between tabs, Home/End jump,
 * Enter/Space or focus activates (automatic activation).
 * When the tabs are wider than their box (phones) the list scrolls sideways: the edge with more tabs
 * fades (data-more) and the active tab is scrolled into view, so no tab is silently cut off.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useSlideIndicator } from "@/components/ui/slide-indicator";

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Optional count shown after the label (mono). */
  count?: number;
  disabled?: boolean;
}

interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix for tab/panel ids (must be unique on the page). */
  idPrefix: string;
}

export function Tabs({ items, value, onChange, label, idPrefix }: TabsProps) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const list = useRef<HTMLDivElement>(null);
  const enabled = items.filter(t => !t.disabled);
  // The underline glides to the selected tab (styles/motion.css).
  useSlideIndicator(list, '.atlas-tab[aria-selected="true"]', [value, items.length]);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const mark = () => {
      const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      el.dataset.more = l && r ? "both" : l ? "left" : r ? "right" : "";
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", mark); ro.disconnect(); };
  }, [items.length]);
  useEffect(() => {
    const el = list.current, tab = refs.current[value];
    if (!el || !tab || el.scrollWidth <= el.clientWidth) return;
    const lr = el.getBoundingClientRect(), tr = tab.getBoundingClientRect();
    el.scrollTo({ left: Math.max(0, el.scrollLeft + (tr.left - lr.left) - (el.clientWidth - tr.width) / 2), behavior: "auto" });
  }, [value]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = enabled.findIndex(t => t.id === value);
    let next: TabItem | undefined;
    if (e.key === "ArrowRight") next = enabled[(i + 1) % enabled.length];
    else if (e.key === "ArrowLeft") next = enabled[(i - 1 + enabled.length) % enabled.length];
    else if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.id);
    refs.current[next.id]?.focus();
  }

  return (
    <div ref={list} role="tablist" aria-label={label} className="atlas-tabs" onKeyDown={onKey}>
      {items.map(t => {
        const selected = t.id === value;
        return (
          <button key={t.id} ref={el => { refs.current[t.id] = el; }} type="button" role="tab"
            id={`${idPrefix}-tab-${t.id}`} aria-controls={`${idPrefix}-panel-${t.id}`}
            aria-selected={selected} tabIndex={selected ? 0 : -1} disabled={t.disabled}
            className="atlas-tab" onClick={() => onChange(t.id)}>
            {t.label}
            {t.count != null && <span className="atlas-tab__count">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The panel for one tab; render only the active one or hide the others. */
export function TabPanel({ idPrefix, id, value, children }: { idPrefix: string; id: string; value: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idPrefix}-panel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`}
      hidden={id !== value} tabIndex={0}>
      {id === value && children}
    </div>
  );
}
