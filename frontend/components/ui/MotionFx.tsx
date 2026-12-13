"use client";

/**
 * Click ripple for the workspace's controls: a soft disc of the control's own text colour spreads from the
 * point that was pressed and fades (styles/motion.css `.fx-ripple`). One document listener, no per-control code.
 * Skipped for disabled controls, non-primary mouse buttons and under prefers-reduced-motion. Mounted once in
 * the workspace layout; renders nothing.
 */
import { useEffect } from "react";

const TARGETS = [
  ".atlas-btn", ".atlas-chip", ".seg__btn", ".atlas-tab", ".ws-dock__item", ".ws-menu__item", ".lc",
  ".ws-mapdock__tile", ".ws-tool", ".type-card", ".ws-option", ".ws-cmd__chip", ".isheet__toggle", ".fold-btn",
].join(", ");
const LIFE = 560;

export default function MotionFx() {
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    function onDown(e: PointerEvent) {
      if (still.matches || e.button !== 0) return;
      const el = (e.target as Element | null)?.closest<HTMLElement>(TARGETS);
      if (!el || el.matches(":disabled, [aria-disabled='true']") || !el.closest(".atlas")) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      // The ripple needs a positioned host; a static control is made relative only while a ripple runs.
      if (getComputedStyle(el).position === "static") { el.style.position = "relative"; el.dataset.fxPos = ""; }
      el.dataset.fxN = String(Number(el.dataset.fxN ?? 0) + 1);
      const host = document.createElement("span");
      host.className = "fx-ripple";
      host.setAttribute("aria-hidden", "true");
      const dot = document.createElement("i");
      const d = Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY)) * 2;
      dot.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${d}px;height:${d}px`;
      host.appendChild(dot);
      el.appendChild(host);
      window.setTimeout(() => {
        host.remove();
        const n = Number(el.dataset.fxN ?? 1) - 1;
        if (n > 0) { el.dataset.fxN = String(n); return; }
        delete el.dataset.fxN;
        if (el.dataset.fxPos != null) { el.style.position = ""; delete el.dataset.fxPos; }
      }, LIFE);
    }
    document.addEventListener("pointerdown", onDown, { passive: true });
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);
  return null;
}
