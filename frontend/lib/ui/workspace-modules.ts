/**
 * Modules shown in the navigation dock and the command palette. Only modules
 * that exist are listed. All live inside the spatial workspace
 * (app/(workspace)/…). `map: true` modules draw on the shared map and get the
 * layer menu; the others are document views over the dimmed map.
 * `primary` modules appear in the phone tab bar; the rest sit under "More".
 */
import {
  BarChart3, Database, Droplets, Gauge, HardDriveDownload, Map as MapIcon, Route, Settings, Shield, TrendingUp,
} from "lucide-react";
import type { Action } from "@/lib/auth-context";
import type { IconType } from "@/components/ui/icon";

export interface WorkspaceModule {
  id: string;
  label: string;
  href: string;
  icon: IconType;
  /** Permission needed to see the module (auth-context `can`). */
  requires: Action;
  /** Draws on the shared map (layer menu shown; search stays in the module). */
  workspace: boolean;
  /** Shown in the phone tab bar. */
  primary?: boolean;
  /** Tab-bar label on phones (the full label is the accessible name and the top-bar title). */
  short?: string;
  /** Dock group (a divider separates groups). */
  group: "Explore" | "Manage";
  description: string;
}

export const MODULES: WorkspaceModule[] = [
  { id: "overview", label: "Overview", href: "/dashboard", icon: Gauge, requires: "read", group: "Explore", workspace: true, primary: true,
    description: "Situation map, key figures, latest records and what's next" },
  { id: "explorer", label: "GIS Explorer", short: "Explorer", href: "/explorer", icon: MapIcon, requires: "read", group: "Explore", workspace: true, primary: true,
    description: "Establishments, hot spots and density on the map, with tools" },
  { id: "establishments", label: "Establishments", short: "Sites", href: "/establishments", icon: Database, requires: "read", group: "Explore", workspace: true, primary: true,
    description: "Registry, WCO records, quality tests, import and export" },
  { id: "generation", label: "WCO Generation", href: "/generation", icon: Droplets, requires: "read", group: "Explore", workspace: true,
    description: "Distribution, by class, ranking and map of mean generation" },
  { id: "forecasting", label: "Forecasting", href: "/forecasting", icon: TrendingUp, requires: "read", group: "Explore", workspace: true,
    description: "LSTM weekly forecast per establishment and city-wide, model metrics" },
  { id: "routes", label: "Route Optimization", short: "Routes", href: "/routes", icon: Route, requires: "read", group: "Explore", workspace: true, primary: true,
    description: "Collector Finder, trips, route planner and navigation" },
  { id: "analytics", label: "Analytics", href: "/analytics", icon: BarChart3, requires: "read", group: "Manage", workspace: true,
    description: "Class, barangay, trend, forecast, hot-spot and route-efficiency charts" },
  { id: "data", label: "Data Management", href: "/data", icon: HardDriveDownload, requires: "read", group: "Manage", workspace: false,
    description: "Import with preview and validation, exports, quality tests, data health" },
  { id: "settings", label: "Settings", href: "/settings", icon: Settings, requires: "read", group: "Manage", workspace: false,
    description: "Units, map colouring, start view, account" },
  { id: "admin", label: "Administration", href: "/admin", icon: Shield, requires: "admin", group: "Manage", workspace: false,
    description: "Users, roles, audit log and model training" },
];

export function moduleForPath(pathname: string): WorkspaceModule | undefined {
  return MODULES.find(m => pathname === m.href || pathname.startsWith(`${m.href}/`));
}
