/**
 * A sliding selection indicator for a row of options (tab strip, segmented control). The hook measures the
 * selected child and publishes its box on the container as CSS variables (--ind-x, --ind-y, --ind-w, --ind-h)
 * plus `data-slide`; styles/motion.css draws the indicator from them and glides it to the new option when the
 * selection changes. Re-measured when the container or any option resizes (fonts, wrapping, panel width).
 */
import { useEffect, type RefObject } from "react";

export function useSlideIndicator(ref: RefObject<HTMLElement>, selector: string, deps: unknown[]) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const sel = el.querySelector<HTMLElement>(selector);
      if (!sel || !sel.offsetWidth || sel.offsetParent !== el) { delete el.dataset.slide; return; }
      el.style.setProperty("--ind-x", `${sel.offsetLeft}px`);
      el.style.setProperty("--ind-y", `${sel.offsetTop}px`);
      el.style.setProperty("--ind-w", `${sel.offsetWidth}px`);
      el.style.setProperty("--ind-h", `${sel.offsetHeight}px`);
      el.dataset.slide = "on";
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    Array.from(el.children).forEach(c => ro.observe(c));
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
