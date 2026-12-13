"use client";

/**
 * One flat halo marker on a react-leaflet map (lib/map/flat-marker.ts): the ring in the ring
 * pane (non-interactive) and the disc in the disc pane (interactive, tooltip children).
 * Client-only (Leaflet). Static specimens: components/map/FlatSwatch.tsx.
 */
import { useRef, type ReactNode } from "react";
import { Marker, useMap } from "react-leaflet";
import type L from "leaflet";
import { DISC_PANE, RING_PANE, discIcon, ensurePanes, flatZ, hasRings, ringIcon, setRingHover, type FlatStyle } from "@/lib/map/flat-marker";

export function FlatMarker({ position, style, interactive = true, title, zBase = 0, onClick, onHover, children }: {
  position: [number, number];
  style: FlatStyle;
  interactive?: boolean;
  title?: string;
  /** Base z-index offset inside the panes (selected/dimmed adjust it). */
  zBase?: number;
  onClick?: (e: L.LeafletMouseEvent) => void;
  /** Pointer enters (true) / leaves (false) the marker. */
  onHover?: (on: boolean) => void;
  /** Usually a <Tooltip>. */
  children?: ReactNode;
}) {
  const map = useMap();
  ensurePanes(map);
  const ring = useRef<L.Marker | null>(null);
  const z = flatZ(style, zBase);
  return (
    <>
      {hasRings(style) && (
        <Marker ref={ring} position={position} pane={RING_PANE} icon={ringIcon(style)} interactive={false} keyboard={false} zIndexOffset={z} />
      )}
      <Marker position={position} pane={DISC_PANE} icon={discIcon(style)} interactive={interactive} keyboard={interactive}
        title={title} zIndexOffset={z} bubblingMouseEvents={false}
        eventHandlers={{
          click: e => onClick?.(e),
          mouseover: () => { setRingHover(ring.current, true); onHover?.(true); },
          mouseout: () => { setRingHover(ring.current, false); onHover?.(false); },
        }}>
        {children}
      </Marker>
    </>
  );
}
