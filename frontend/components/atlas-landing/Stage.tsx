"use client";

/**
 * Host for one 3D scene on the landing page. The scene module (three + react-three-fiber) is only fetched once
 * the stage comes near the viewport and the browser can create a WebGL context; otherwise, or if the scene
 * throws, the 2D fallback is shown. `active` tells the scene whether it is on screen so it can stop rendering.
 */
import { Component, useEffect, useRef, useState, type ReactNode } from "react";

let webglCache: boolean | null = null;
export function hasWebGL() {
  if (webglCache != null) return webglCache;
  try {
    const c = document.createElement("canvas");
    webglCache = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { webglCache = false; }
  return webglCache;
}

class Guard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { /* the fallback says enough; nothing to report from a public page */ }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

interface Props {
  className?: string;
  /** Renders the scene; receives whether the stage is on screen. */
  scene: (active: boolean) => ReactNode;
  fallback: ReactNode;
  /** Mount the scene immediately (the hero) instead of when it nears the viewport. */
  eager?: boolean;
  children?: ReactNode;
}

export default function Stage({ className = "", scene, fallback, eager = false, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [gl, setGl] = useState<boolean | null>(null);
  const [near, setNear] = useState(eager);
  const [active, setActive] = useState(eager);

  useEffect(() => { setGl(hasWebGL()); }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); setActive(true); return; }
    const io = new IntersectionObserver(([e]) => {
      setActive(e.isIntersecting);
      if (e.isIntersecting) setNear(true);
    }, { rootMargin: "240px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`al-stage ${className}`} data-gl={gl == null ? "pending" : gl ? "on" : "off"}>
      {gl === false && fallback}
      {gl && near && <Guard fallback={fallback}>{scene(active)}</Guard>}
      {children}
    </div>
  );
}
