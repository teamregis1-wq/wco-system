/**
 * Explorer map tools, shared by the tool dock and Help & labels.
 * Kept in its own module so HelpPanel and ToolDock do not import each other
 * (that cycle broke the /explorer prerender in production builds).
 */
import { Hand, MapPin, MousePointer2, PenTool, Ruler } from "lucide-react";
import type { IconType } from "@/components/ui/icon";
import type { Tool } from "@/components/workspace/explorer/ExplorerStore";

export const TOOLS: { id: Tool; label: string; key: string; icon: IconType; hint: string; mobile?: boolean }[] = [
  { id: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a marker; Shift-click adds it to the selection", mobile: true },
  { id: "pan", label: "Pan", key: "H", icon: Hand, hint: "Drag the map; markers ignore clicks" },
  { id: "measure", label: "Measure", key: "M", icon: Ruler, hint: "Click points for straight-line distance; double-click or Esc finishes", mobile: true },
  { id: "pin", label: "Drop pin", key: "P", icon: MapPin, hint: "Click to drop a pin" },
  { id: "area", label: "Draw area", key: "A", icon: PenTool, hint: "Draw a polygon (or rectangle) to summarise establishments inside" },
];
