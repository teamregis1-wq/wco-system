"use client";

/**
 * Tool dock (bottom-centre, map modules only). Every tool works; the active
 * one is pressed (mint). From tablet width up each tool shows its name under the icon (F25); the key is in
 * its tooltip and in Help & labels. Single-key shortcuts when not typing:
 *   V select · H pan · M measure · P drop pin · A draw area · L layers
 *   K density heatmap · R route planning · ? Help & labels (handled by HelpPanel, everywhere)
 */
import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Flame, HelpCircle, Layers, PenTool, Route, Square } from "lucide-react";
import { ICON } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/layout/Toast";
import { useWorkspace } from "@/components/workspace/WorkspaceContext";
import { useExplorer, type Tool } from "@/components/workspace/explorer/ExplorerStore";
import { FoldButton, FoldPill, useFold } from "@/components/ui/Fold";
import { openHelp } from "@/components/workspace/HelpPanel";
import { TOOLS } from "@/components/workspace/explorer/tools";

export function useRoutePlanningHref() {
  const { selectedId } = useWorkspace();
  const { multi, pin } = useExplorer();
  return useCallback(() => {
    const ids = multi.size ? Array.from(multi) : selectedId ? [selectedId] : [];
    const q = new URLSearchParams();
    if (ids.length) { q.set("mode", "tsp"); q.set("ids", ids.join(",")); }
    if (pin) q.set("depot", `${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`);
    return `/routes${q.toString() ? `?${q.toString().replace(/%2C/g, ",")}` : ""}`;
  }, [multi, selectedId, pin]);
}

export default function ToolDock() {
  const router = useRouter();
  const { layers, setLayerVisible } = useWorkspace();
  const ex = useExplorer();
  const routeHref = useRoutePlanningHref();
  const heatOn = layers.find(l => l.id === "heat")?.visible ?? false;

  const choose = useCallback((t: Tool) => {
    ex.setTool(t);
    if (t !== "area") ex.setDrawing([]);
    if (t === "measure") { ex.setMeasure([]); ex.setMeasureDone(false); }
  }, [ex]);

  const toggleHeat = useCallback(() => setLayerVisible("heat", !heatOn), [setLayerVisible, heatOn]);
  const planRoute = useCallback(() => {
    const href = routeHref();
    if (href.includes("ids=")) toast("Opening the route planner with your selection.", "info");
    router.push(href);
  }, [routeHref, router]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable=true]")) return;
      const k = e.key.toLowerCase();
      const tool = TOOLS.find(t => t.key.toLowerCase() === k);
      if (tool) { e.preventDefault(); choose(tool.id); return; }
      if (k === "l") { e.preventDefault(); ex.setLayersPanel(!ex.layersPanel); }
      else if (k === "k") { e.preventDefault(); toggleHeat(); }
      else if (k === "r") { e.preventDefault(); planRoute(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose, ex, toggleHeat, planRoute]);

  const active = TOOLS.find(t => t.id === ex.tool);
  const [folded, setFolded] = useFold("explorer-tools", false);
  // Minimized: one pill; the keyboard shortcuts above keep working.
  if (folded) return <div className="atlas ws-tooldock-wrap"><FoldPill label="Map tools" icon={active?.icon} onClick={() => setFolded(false)} /></div>;

  return (
    <div className="atlas ws-tooldock-wrap">
      {ex.tool === "area" && (
        <div className="ws-tooldock__options" role="radiogroup" aria-label="Area shape">
          {([["polygon", "Polygon", PenTool], ["rectangle", "Rectangle", Square]] as const).map(([s, l, Icon]) => (
            <button key={s} type="button" role="radio" aria-checked={ex.areaShape === s} className="atlas-btn atlas-btn--sm"
              onClick={() => { ex.setAreaShape(s); ex.setDrawing([]); }}>
              <Icon size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden /> {l}
            </button>
          ))}
        </div>
      )}
      <div className="ws-tooldock" role="toolbar" aria-label="Map tools">
        {TOOLS.map(t => {
          const Icon = t.icon;
          return (
            <Tooltip key={t.id} content={<>{t.label} <kbd className="atlas-kbd">{t.key}</kbd> · {t.hint}</>}>
              <button type="button" className={`ws-tool${t.mobile ? "" : " ws-tool--desk"}`} aria-pressed={ex.tool === t.id}
                aria-label={`${t.label} (${t.key})`} onClick={() => choose(t.id)}>
                <Icon size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
                <span className="ws-tool__name" aria-hidden>{t.label}</span>
              </button>
            </Tooltip>
          );
        })}
        <span className="ws-tooldock__sep" aria-hidden />
        <Tooltip content={<>Layers panel <kbd className="atlas-kbd">L</kbd></>}>
          <button type="button" className="ws-tool" aria-pressed={ex.layersPanel} aria-label="Layers (L)"
            onClick={() => ex.setLayersPanel(!ex.layersPanel)}>
            <Layers size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
            <span className="ws-tool__name" aria-hidden>Layers</span>
          </button>
        </Tooltip>
        <Tooltip content={<>WCO density heatmap (KDE) <kbd className="atlas-kbd">K</kbd></>}>
          <button type="button" className="ws-tool ws-tool--desk" aria-pressed={heatOn} aria-label="Density heatmap (K)" onClick={toggleHeat}>
            <Flame size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
            <span className="ws-tool__name" aria-hidden>Heat map</span>
          </button>
        </Tooltip>
        <Tooltip content={<>Route planning with the current selection <kbd className="atlas-kbd">R</kbd></>}>
          <button type="button" className="ws-tool ws-tool--desk" aria-label="Route planning (R)" onClick={planRoute}>
            <Route size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
            <span className="ws-tool__name" aria-hidden>Route</span>
          </button>
        </Tooltip>
        <Tooltip content={<>Keyboard shortcuts and what the labels mean <kbd className="atlas-kbd">?</kbd></>}>
          <button type="button" className="ws-tool ws-tool--desk" aria-label="Shortcuts and help (?)"
            onClick={() => openHelp("shortcuts")}>
            <HelpCircle size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
            <span className="ws-tool__name" aria-hidden>Shortcuts</span>
          </button>
        </Tooltip>
        <span className="ws-tooldock__sep" aria-hidden />
        <FoldButton label="Minimize map tools" onClick={() => setFolded(true)} />
      </div>
      <div className="ws-tooldock__status" aria-live="polite">
        {active && active.id !== "select" ? `${active.label}: ${active.hint}` : ""}
      </div>
    </div>
  );
}
