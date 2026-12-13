"use client";

/**
 * Chart motion (the living map, extended to the graphs): Recharts series glide to their new values when a
 * filter, target or period changes, instead of being redrawn from nothing, and grow in once when they
 * first appear. One timing for every chart; off under prefers-reduced-motion (and in print, where the
 * chart is already at rest).
 *
 *   <Bar ... {...chartMotion} />   where   const chartMotion = useChartMotion();
 */
import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export interface ChartMotion {
  isAnimationActive: boolean;
  animationDuration: number;
  animationEasing: "ease-out";
}

export function useChartMotion(): ChartMotion {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const update = () => setOn(!mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  // 480 ms: long enough to follow a bar to its new value, short enough for routine filtering.
  return { isAnimationActive: on, animationDuration: 480, animationEasing: "ease-out" };
}
