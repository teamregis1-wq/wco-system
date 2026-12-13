"use client";

/**
 * Accessible tooltip: shows on hover and keyboard focus, hides on Esc/blur.
 * Rendered in a portal with fixed positioning so panels with overflow:hidden
 * never clip it. The content is linked with aria-describedby.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Side = "top" | "bottom" | "left" | "right";

interface Props {
  content: ReactNode;
  children: ReactNode;
  side?: Side;
  /** ms before showing on hover (focus shows immediately). */
  delay?: number;
  /** Full-width anchor (for visuals that fill their box). */
  block?: boolean;
}

export function Tooltip({ content, children, side = "top", delay = 300, block }: Props) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; transform: string } | null>(null);

  const place = useCallback(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const gap = 6;
    const at: Record<Side, { left: number; top: number; transform: string }> = {
      top:    { left: r.left + r.width / 2, top: r.top - gap,         transform: "translate(-50%, -100%)" },
      bottom: { left: r.left + r.width / 2, top: r.bottom + gap,      transform: "translate(-50%, 0)" },
      left:   { left: r.left - gap,         top: r.top + r.height / 2, transform: "translate(-100%, -50%)" },
      right:  { left: r.right + gap,        top: r.top + r.height / 2, transform: "translate(0, -50%)" },
    };
    setPos(at[side]);
  }, [side]);

  const show = useCallback((immediate: boolean) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (immediate) place();
    else timer.current = window.setTimeout(place, delay);
  }, [delay, place]);

  const hide = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    setPos(null);
  }, []);

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    // Keyboard focus scrolls an off-screen anchor into view: follow it instead of closing.
    const onScroll = () => { if (anchor.current?.contains(document.activeElement)) place(); else hide(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("scroll", onScroll, true); };
  }, [pos, hide, place]);

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  return (
    <>
      <span ref={anchor} style={block ? { display: "flex", width: "100%" } : { display: "inline-flex" }} aria-describedby={pos ? id : undefined}
        onMouseEnter={() => show(false)} onMouseLeave={hide} onFocus={() => show(true)} onBlur={hide}>
        {children}
      </span>
      {pos && typeof document !== "undefined" && createPortal(
        <div id={id} role="tooltip" className="atlas atlas-tip" style={pos}>{content}</div>,
        document.body,
      )}
    </>
  );
}
