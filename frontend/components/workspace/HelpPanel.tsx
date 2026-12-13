"use client";

/**
 * Help & labels: what the on-screen labels mean, every keyboard shortcut, and how the workspace is laid
 * out (docs/ATLAS_WORKSPACE_GUIDE.md, in the app). One drawer for the whole workspace, opened from the
 * account menu, phone "More", the command palette, the Explorer tool dock, or "?" anywhere (not while typing).
 * A first sign-in on a browser gets one dismissible pointer to it; it is not shown again for that account.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth-context";
import { hotspotPalette } from "@/lib/ui/tokens";
import { Drawer } from "@/components/ui/Drawer";
import { Tabs, TabPanel } from "@/components/ui/Tabs";
import { PROVENANCE, type Provenance } from "@/components/ui/Chip";
import { Kbd } from "@/components/ui/Readout";
import { toast } from "@/components/layout/Toast";
import { TOOLS } from "@/components/workspace/explorer/tools";

export type HelpTab = "labels" | "shortcuts" | "workspace";
const HELP_EVENT = "atlas:help";

/** Open the Help & labels drawer (on a given tab) from anywhere in the workspace. */
export function openHelp(tab: HelpTab = "labels") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(HELP_EVENT, { detail: tab }));
}

const TABS: { id: HelpTab; label: string }[] = [
  { id: "labels", label: "Labels" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "workspace", label: "Workspace" },
];

const PROV_ORDER: Provenance[] = ["modeled", "forecast", "road", "straight", "mixed", "estimate", "lab", "simulated"];

const HOTSPOT_ROWS: [keyof typeof hotspotPalette, string][] = [
  ["hot99", "A cluster of high-WCO establishments, p\u00a0<\u00a00.01 (Getis-Ord Gi*)."],
  ["hot95", "A cluster of high-WCO establishments, p\u00a0<\u00a00.05."],
  ["cold95", "A cluster of low-WCO establishments, p\u00a0<\u00a00.05."],
  ["ns", "No significant clustering; hidden on the map unless Show not significant is on."],
];

const EVERYWHERE: [string, string][] = [
  ["/", "Search establishments, barangays, places, modules and actions"],
  ["Ctrl/⌘ + K", "Command palette"],
  ["Shift + Enter", "In search: add the highlighted establishment to Compare"],
  ["?", "Help & labels (this panel)"],
  ["Esc", "Close the top panel or menu"],
];

const EXPLORER: [string, string][] = [
  ...TOOLS.map(t => [t.key, `${t.label}: ${t.hint}`] as [string, string]),
  ["L", "Layers panel"],
  ["K", "WCO density heatmap (KDE)"],
  ["R", "Route planning with the current selection"],
  ["Shift + click", "Add or remove a marker from the selection"],
  ["Enter", "Finish a measurement or close the polygon"],
  ["⌫", "Remove the last measured or drawn point"],
  ["Esc", "Finish measuring or cancel drawing, then close the top panel"],
];

const SCREEN: [string, ReactNode][] = [
  ["Navigation", "The dock on the left (the tab bar on phones) opens the modules your role may use. The arrow at its foot shows their names. On phones, More holds the rest."],
  ["Command bar", "The current module and selected establishment, Search, the map layers of this module, the command palette and your account menu."],
  ["Map", "One map of Batangas City stays in place while you change modules; each module adds its own layers and panels."],
  ["Status bar", "Cursor position, zoom and scale, establishments in view, filtered and in total, active layers, the date of the newest record, and API and road-routing health."],
  ["Panels", "Drag a panel by its title bar, minimize it, or close it with × or Esc. On phones panels slide up from the bottom."],
  ["Compare", "Pin up to four establishments with the ☆ on a card or in the Inspector to see them side by side."],
  ["(i) buttons", "Method notes: where a figure comes from and how it is calculated."],
];

function Keys({ k }: { k: string }) {
  return <>{k.split(" + ").map((part, i) => <span key={part}>{i > 0 && " + "}<Kbd>{part}</Kbd></span>)}</>;
}

function KeyList({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="help__sec">
      <h3 className="help__h">{title}</h3>
      <dl className="help__keys">
        {rows.map(([k, d]) => <div key={k + d}><dt><Keys k={k} /></dt><dd>{d}</dd></div>)}
      </dl>
    </section>
  );
}

export default function HelpPanel() {
  const { user } = useAuth();
  const [tab, setTab] = useState<HelpTab | null>(null);
  const close = useCallback(() => setTab(null), []);

  useEffect(() => {
    const onOpen = (e: Event) => setTab(((e as CustomEvent).detail as HelpTab) ?? "labels");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable=true]")) return;
      e.preventDefault();
      setTab(t => (t ? null : "shortcuts"));
    };
    window.addEventListener(HELP_EVENT, onOpen);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(HELP_EVENT, onOpen); window.removeEventListener("keydown", onKey); };
  }, []);

  // One pointer to this panel on an account's first visit in this browser.
  useEffect(() => {
    if (!user) return;
    const key = `atlas.help.intro:v1:${user.id}`;
    try { if (localStorage.getItem(key)) return; } catch { return; }
    // Marked as seen only when it is shown, so an effect re-run (a new user object) cannot swallow it.
    const t = window.setTimeout(() => {
      try { localStorage.setItem(key, "1"); } catch { /* private mode: show it anyway */ }
      const where = window.matchMedia("(max-width: 767px)").matches ? "It is under More any time." : "Press ? any time, or use your account menu.";
      toast(`New here? Help & labels explains MODELED, FORECAST, ROAD and the other labels. ${where}`,
        "info", { label: "Open help", onClick: () => openHelp("labels") });
    }, 1500);
    return () => window.clearTimeout(t);
  }, [user]);

  if (!tab) return null;
  return (
    <Drawer title="Help & labels" subtitle="What the labels mean, keyboard shortcuts, and the workspace" onClose={close} width={440}
      label="Help and labels" className="drawer--help"
      toolbar={<Tabs items={TABS} value={tab} onChange={id => setTab(id as HelpTab)} label="Help topics" idPrefix="help" />}>

      <TabPanel idPrefix="help" id="labels" value={tab}>
        <div className="help">
          <section className="help__sec">
            <h3 className="help__h">Where a figure comes from</h3>
            <p className="help__p">A label next to a figure says what kind of number it is. Hover or focus one anywhere for the same note.</p>
            <dl className="help__defs">
              {PROV_ORDER.map(k => (
                <div key={k}><dt><span className="atlas-prov" data-kind={k}>{PROVENANCE[k].label}</span></dt><dd>{PROVENANCE[k].explain}</dd></div>
              ))}
            </dl>
          </section>
          <section className="help__sec">
            <h3 className="help__h">Hot-spot classes</h3>
            <dl className="help__defs">
              {HOTSPOT_ROWS.map(([k, d]) => (
                <div key={k}>
                  <dt><span className="statusdot-l"><span className="statusdot" style={{ background: hotspotPalette[k].color }} aria-hidden />{hotspotPalette[k].label}</span></dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
            <p className="help__p">Classes use unadjusted p-values. Overview and Analytics say how many hot spots stay significant after
              Benjamini–Hochberg FDR correction, and the Inspector shows each establishment&apos;s FDR p-value. The map legend lists all
              seven styles; the analysis produces the four above, so the others show 0.</p>
          </section>
          <section className="help__sec">
            <h3 className="help__h">Units</h3>
            <p className="help__p">Volumes are litres per week (<b>L/week</b>); totals over several weeks are litres (<b>L</b>).
              Distances are in kilometres, times in minutes. Dates read like <b>Nov 16, 2026</b>; exports use ISO dates (2026-11-16).</p>
          </section>
          <section className="help__sec">
            <h3 className="help__h">Small visuals</h3>
            <dl className="help__defs help__defs--text">
              <div><dt>WCO bar</dt><dd>A volume against the largest establishment in the city.</dd></div>
              <div><dt>Potential meter</dt><dd>Three segments from the hot-spot analysis: 3 at p&nbsp;&lt;&nbsp;0.01, 2 at p&nbsp;&lt;&nbsp;0.05, 1 not a significant hot spot.</dd></div>
              <div><dt>Sparkline</dt><dd>Recent recorded weeks (solid line) and the forecast (dashed).</dd></div>
              <div><dt>Stop timeline</dt><dd>A route from its start through numbered stops, with each leg&apos;s distance.</dd></div>
            </dl>
          </section>
        </div>
      </TabPanel>

      <TabPanel idPrefix="help" id="shortcuts" value={tab}>
        <div className="help">
          <p className="help__p">Single-key shortcuts work whenever you are not typing in a field.</p>
          <KeyList title="Everywhere" rows={EVERYWHERE} />
          <KeyList title="GIS Explorer" rows={EXPLORER} />
        </div>
      </TabPanel>

      <TabPanel idPrefix="help" id="workspace" value={tab}>
        <div className="help">
          <section className="help__sec">
            <h3 className="help__h">The screen</h3>
            <dl className="help__defs help__defs--text">
              {SCREEN.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
            </dl>
          </section>
          <section className="help__sec">
            <h3 className="help__h">Sharing a view</h3>
            <p className="help__p">The GIS Explorer keeps the map position, layers, filters, drawn area, pin, selection and compare tray in
              the page address. <b>Copy link to this view</b> (account menu, or the Layers panel) gives a link that reopens exactly that view.</p>
          </section>
        </div>
      </TabPanel>
    </Drawer>
  );
}
