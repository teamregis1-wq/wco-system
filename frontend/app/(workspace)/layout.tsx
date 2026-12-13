"use client";

/**
 * Spatial workspace shell for every module in app/(workspace)/.
 *
 * The map, dock, command bar and status bar are rendered HERE, so switching
 * between workspace modules keeps the same map instance and view; module pages
 * only add their layers (<MapLayers>) and panels. Sign-in is enforced once for
 * the whole group. Leaflet is client-only (next/dynamic, ssr: false).
 */
import dynamic from "next/dynamic";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import { Toaster } from "@/components/layout/Toast";
import CommandBar from "@/components/workspace/CommandBar";
import CompareTray from "@/components/workspace/CompareTray";
import HelpPanel from "@/components/workspace/HelpPanel";
import MotionFx from "@/components/ui/MotionFx";
import NavDock from "@/components/workspace/NavDock";
import StatusBar from "@/components/workspace/StatusBar";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceContext";
import "@/styles/workspace.css";
// Loaded after workspace.css: phone / tablet refinements only (every rule is inside a non-desktop media query).
import "@/styles/responsive.css";
// Information sheets and key-figure bands (one look for every module's key results).
import "@/styles/sheet.css";
// Palette harmony: one set of tones for buttons, tabs, chips, tables, notes, tooltips and the frame.
import "@/styles/palette.css";
// Map controls (legend, layer tile, recentre / fit / zoom) in the right-hand gutter, clear of every panel.
import "@/styles/map-controls.css";
// Tables: centred cells, content-sized columns, compact rows, emphasized headers and titles.
import "@/styles/tables.css";
// The ATLAS design system: tokens plus one style per kind of element, applied to every module.
import "@/styles/design-system.css";
// Motion: feedback, panel continuity and the living map (loaded last; see its header for the thesis).
import "@/styles/motion.css";
// Forecasting page: its section surfaces and the biodiesel potential sections (scoped to .fc-page and .bd).
import "@/styles/forecasting.css";

const WorkspaceMap = dynamic(() => import("@/components/workspace/WorkspaceMap"), {
  ssr: false,
  loading: () => <div className="ws-map ws-map--loading" role="status">Loading map…</div>,
});

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <WorkspaceProvider>
        <div className="atlas ws-root">
          <WorkspaceMap />
          <NavDock />
          <CommandBar />
          {children}
          <CompareTray />
          <HelpPanel />
          <MotionFx />
          <StatusBar />
          <Toaster />
        </div>
      </WorkspaceProvider>
    </ProtectedRoute>
  );
}
