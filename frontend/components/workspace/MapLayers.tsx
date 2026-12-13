"use client";

/**
 * Lets a module page draw on the shared workspace map with ordinary
 * react-leaflet components (<CircleMarker>, <ImageOverlay>, useMap(), …),
 * even though the page is not rendered inside <MapContainer>: we provide
 * react-leaflet's context for the shared map instance.
 *
 * Renders nothing until the map exists. Client-only (imports Leaflet code):
 * use it from components loaded with next/dynamic({ ssr: false }).
 */
import { useMemo, type ReactNode } from "react";
import { LeafletProvider, createLeafletContext } from "@react-leaflet/core";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";

export default function MapLayers({ children }: { children: ReactNode }) {
  const { map } = useWorkspace();
  const ctx = useMemo(() => (map ? createLeafletContext(map) : null), [map]);
  if (!ctx) return null;
  return <LeafletProvider value={ctx}>{children}</LeafletProvider>;
}
