/** Loading placeholders. The shimmer stops under prefers-reduced-motion. */

export function Skeleton({ width = "100%", height = 12, radius }: { width?: number | string; height?: number | string; radius?: number }) {
  return <span className="atlas-skel" aria-hidden style={{ width, height, borderRadius: radius }} />;
}

/** Placeholder table/list rows while data loads. Announced once to screen readers. */
export function SkeletonRows({ rows = 6, columns = 4, label = "Loading" }: { rows?: number; columns?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} style={{ display: "flex", flexDirection: "column" }}>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} style={{ display: "grid", gridTemplateColumns: `2fr repeat(${Math.max(0, columns - 1)}, 1fr)`,
                              gap: 12, alignItems: "center", height: 32, padding: "0 10px",
                              borderBottom: "1px solid var(--atlas-line)" }}>
          {Array.from({ length: columns }).map((__, c) => (
            <Skeleton key={c} height={10} width={c === 0 ? "70%" : "55%"} />
          ))}
        </div>
      ))}
    </div>
  );
}
