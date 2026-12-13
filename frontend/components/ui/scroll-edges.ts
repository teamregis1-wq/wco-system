/**
 * Marks a horizontally scrolling box with the edges that still have content past them
 * (`data-more="left" | "right" | "both"`), so CSS can fade that edge: a column cut off by a narrow panel
 * then reads as "more this way" instead of as the end of the table. Same rule as the tab strip (Tabs.tsx).
 */
import { useEffect, type RefObject } from "react";

export function useScrollEdges(ref: RefObject<HTMLElement>, deps: unknown[] = []) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      const v = l && r ? "both" : l ? "left" : r ? "right" : "";
      if ((el.dataset.more ?? "") !== v) { if (v) el.dataset.more = v; else delete el.dataset.more; }
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", mark); ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
