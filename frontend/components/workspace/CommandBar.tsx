"use client";

/**
 * Top command bar: ATLAS wordmark, module + selection breadcrumb, universal
 * search (establishments, barangays, modules, actions), layer menu on map
 * modules, command palette (Ctrl/Cmd+K) and the user menu.
 * Every action listed exists and works.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Check, ChevronDown, ChevronRight, Command, Copy, Crosshair, HelpCircle, Keyboard, KeyRound, Layers, Link2, LogOut, Palette as PaletteIcon, RotateCcw, Search, X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { iconFor } from "@/lib/establishments/class-meta";
import { useEstablishments, type EstablishmentRow } from "@/lib/data";
import { brandFont } from "@/lib/ui/fonts";
import { searchPlaces } from "@/lib/map/geocode";
import { classColor, classLabel } from "@/lib/ui/tokens";
import { LogoMark } from "@/components/layout/Logo";
import { RESET_LAYOUT_EVENT } from "@/components/ui/FloatingPanel";
import { MODULES, moduleForPath } from "@/lib/ui/workspace-modules";
import { viewStore } from "@/lib/map/map-stores";
import { ICON } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/Button";
import { focusMenuIfKeyboard, onMenuKey } from "@/components/ui/menu-keys";
import { toast } from "@/components/layout/Toast";
import ChangePasswordModal from "@/components/auth/ChangePasswordModal";
import ResultList from "@/components/workspace/ResultList";
import { openHelp } from "@/components/workspace/HelpPanel";
import { search, type SearchResult } from "@/components/workspace/search";
import { useWorkspace, type PaletteAction } from "@/components/workspace/WorkspaceContext";

/** Backend study area (app/core/config.py study_area_*): coordinates inside it count as "mapped". */
const STUDY_AREA = { minLat: 13.2, maxLat: 14.4, minLng: 120.3, maxLng: 121.8 };

/** Click outside / Esc closes a dropdown. */
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open, close, ref]);
}

export default function CommandBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, can, signOut } = useAuth();
  const ws = useWorkspace();
  const { data: establishments } = useEstablishments();
  const activeModule = moduleForPath(pathname);
  const onExplorer = activeModule?.id === "explorer";
  const modules = useMemo(() => MODULES.filter(m => can(m.requires)), [can]);

  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  const layersRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  const selected = establishments?.find(e => e.id === ws.selectedId) ?? null;

  // ── Navigation helpers ──────────────────────────────────────────────────
  const ensureMap = useCallback(() => {
    if (!moduleForPath(pathname)?.workspace) router.push("/explorer");
  }, [pathname, router]);

  const goEstablishment = useCallback((e: EstablishmentRow) => {
    ensureMap();
    ws.select(e.id);
    ws.flyTo(e.latitude, e.longitude, 17);
  }, [ensureMap, ws]);

  // ── Global palette actions (only implemented ones) ──────────────────────
  const globalActions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [];
    if (establishments?.length) {
      list.push({ id: "fit-all", group: "Map", icon: Crosshair, label: "Show all establishments",
        run: () => { ensureMap(); ws.fitBounds(establishments.map(e => [e.latitude, e.longitude])); } });
    }
    for (const l of ws.layers) {
      list.push({ id: `layer-${l.id}`, group: "Layers", icon: Layers, label: `${l.visible ? "Hide" : "Show"} ${l.label}`,
        run: () => ws.setLayerVisible(l.id, !l.visible) });
    }
    // Marker colouring only exists in the GIS Explorer (other modules colour by class).
    if (onExplorer) {
      list.push({ id: "color", group: "Layers", icon: PaletteIcon,
        label: ws.markerColor === "class" ? "Color by: Hotspot" : "Color by: Establishment type",
        run: () => ws.setMarkerColor(ws.markerColor === "class" ? "gi" : "class") });
    }
    list.push({ id: "copy-centre", group: "Map", icon: Copy, label: "Copy map centre coordinates",
      run: () => {
        const v = viewStore.get();
        if (!v) return;
        const text = `${v.lat.toFixed(6)}, ${v.lng.toFixed(6)}`;
        void navigator.clipboard?.writeText(text).then(() => toast(`Copied ${text}`, "success"),
          () => toast("Clipboard unavailable in this browser.", "warning"));
      } });
    if (ws.selectedId != null) {
      list.push({ id: "clear-sel", group: "Selection", icon: X, label: "Clear selection", run: () => ws.select(null) });
    }
    list.push({ id: "reset-layout", group: "View", icon: RotateCcw, label: "Reset layout (panel positions and sizes)",
      run: () => {
        try { Object.keys(localStorage).filter(k => k.startsWith("atlas.panel.") || k.startsWith("atlas.doc.")).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
        window.dispatchEvent(new Event(RESET_LAYOUT_EVENT));
        toast("Layout reset.", "info");
      } });
    list.push({ id: "help", group: "Help", icon: HelpCircle, label: "Help & labels: what MODELED, FORECAST, ROAD and the other labels mean",
      run: () => openHelp("labels") });
    list.push({ id: "help-keys", group: "Help", icon: Keyboard, label: "Keyboard shortcuts", shortcut: "?", run: () => openHelp("shortcuts") });
    list.push({ id: "pw", group: "Account", icon: KeyRound, label: "Change password", run: () => setPwOpen(true) });
    list.push({ id: "signout", group: "Account", icon: LogOut, label: "Sign out", run: signOut });
    return [...list, ...ws.actions];
  }, [establishments, ws, ensureMap, signOut, onExplorer]);

  // Places (OpenStreetMap geocoder), debounced; only once 3+ characters are typed.
  const [places, setPlaces] = useState<Extract<SearchResult, { kind: "place" }>[]>([]);
  useEffect(() => {
    const q = query.trim();
    if (!searchOpen || q.length < 3) { setPlaces([]); return; }
    let live = true;
    const t = window.setTimeout(() => {
      searchPlaces(q).then(rows => {
        if (!live) return;
        setPlaces(rows.slice(0, 3).map((p, i) => {
          const [first, ...rest] = p.display_name.split(",");
          return { kind: "place" as const, id: `p${i}-${p.lat},${p.lon}`, title: first.trim(), detail: rest.slice(0, 2).join(",").trim(),
                   lat: parseFloat(p.lat), lng: parseFloat(p.lon) };
        }));
      }).catch(() => { if (live) setPlaces([]); });
    }, 650);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, searchOpen]);

  const results = useMemo(() => [...search(query, {
    establishments: establishments ?? [], modules, actions: globalActions,
  }), ...places], [query, establishments, modules, globalActions, places]);

  // Counter chip: active establishments, and how many have coordinates inside the study area.
  const counts = useMemo(() => {
    const list = establishments ?? [];
    const mapped = list.filter(e => Number.isFinite(e.latitude) && Number.isFinite(e.longitude)
      && e.latitude >= STUDY_AREA.minLat && e.latitude <= STUDY_AREA.maxLat
      && e.longitude >= STUDY_AREA.minLng && e.longitude <= STUDY_AREA.maxLng).length;
    const byClass = Object.keys(classLabel).map(k => ({ k, n: list.filter(e => e.type === k).length }));
    return { total: list.length, mapped, byClass };
  }, [establishments]);
  const [classesOpen, setClassesOpen] = useState(false);
  const classesRef = useRef<HTMLDivElement>(null);
  useDismiss(classesOpen, () => setClassesOpen(false), classesRef);

  const choose = useCallback((r: SearchResult) => {
    setSearchOpen(false);
    setPaletteOpen(false);
    setMobileSearch(false);
    setQuery("");
    if (r.kind === "establishment") goEstablishment(r.item);
    else if (r.kind === "barangay") { ensureMap(); ws.select(null); ws.fitBounds(r.members.map(e => [e.latitude, e.longitude])); }
    else if (r.kind === "module") router.push(r.module.href);
    else if (r.kind === "place") { ensureMap(); ws.select(null); ws.flyTo(r.lat, r.lng, 16); }
    else r.action.run();
  }, [goEstablishment, ensureMap, ws, router]);

  // Ctrl/Cmd+K: palette · "/": focus search.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select, [contenteditable=true]");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(o => !o); return; }
      if (e.key === "/" && !typing) { e.preventDefault(); inputRef.current?.focus(); setSearchOpen(true); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useDismiss(searchOpen, () => setSearchOpen(false), searchBox);
  useDismiss(layersOpen, () => setLayersOpen(false), layersRef);
  useDismiss(userOpen, () => setUserOpen(false), userRef);

  const compareFromSearch = useCallback((r: Extract<SearchResult, { kind: "establishment" }>) => {
    if (ws.addCompare(r.item.id)) toast(`${r.item.name} added to compare.`, "success");
    else toast(ws.compare.includes(r.item.id) ? "Already in compare." : "The compare tray holds 4 establishments.", "warning");
  }, [ws]);

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setSearchOpen(true); setActive(a => Math.min(results.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && e.shiftKey && results[active]?.kind === "establishment") {
      e.preventDefault(); compareFromSearch(results[active] as Extract<SearchResult, { kind: "establishment" }>);
    }
    else if (e.key === "Enter" && results[active]) { e.preventDefault(); choose(results[active]); }
    else if (e.key === "Escape") { e.preventDefault(); setSearchOpen(false); setQuery(""); (e.target as HTMLInputElement).blur(); }
  }

  if (!user) return null;
  const brgyCrumb = !!selected?.barangay && !selected.name.toLowerCase().includes(selected.barangay.toLowerCase());
  const initials = user.full_name.split(/\s+/).map(p => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <>
      <header className="atlas ws-cmd" data-search-open={mobileSearch}>
        <Link href="/dashboard" className="ws-cmd__disc" aria-label="ATLAS: Overview" title="ATLAS">
          <LogoMark size={26} />
        </Link>
        <Link href="/dashboard" className={`ws-cmd__brand ${brandFont.className}`} tabIndex={-1} aria-hidden>
          ATLAS
        </Link>
        {/* Wide screens: the module name, or (with a selection) barangay › establishment; the dock already marks
            the module. Tablets and phones show the module name only. */}
        <nav aria-label="Breadcrumb" className="ws-cmd__crumbs" data-sel={selected ? "" : undefined}>
          <ol>
            <li className="ws-cmd__crumb-module" aria-current={!selected ? "page" : undefined}>{activeModule?.label ?? "Workspace"}</li>
            {/* The barangay crumb only when the name does not already carry it ("Restaurant RS001 — Poblacion"). */}
            {brgyCrumb && <li className="ws-cmd__crumb-sel">Brgy. {selected!.barangay}</li>}
            {brgyCrumb && <ChevronRight size={12} aria-hidden className="ws-cmd__crumb-sel" />}
            {selected && <li aria-current="page" className="ws-cmd__crumb-sel ws-cmd__crumb-strong">{selected.name}</li>}
          </ol>
        </nav>

        <div className="ws-cmd__search" ref={searchBox}>
          <span className="ws-cmd__searchlabel" aria-hidden>SEARCH</span>
          <div className="ws-cmd__field">
          <Search size={ICON.md} strokeWidth={ICON.stroke} aria-hidden className="ws-cmd__search-icon" />
          <input ref={inputRef} type="search" value={query} placeholder="Find an establishment, barangay, or place…"
            role="combobox" aria-expanded={searchOpen && results.length > 0} aria-controls="ws-search-results"
            aria-activedescendant={searchOpen && results[active] ? `ws-search-results-${active}` : undefined}
            aria-label="Search" autoComplete="off" spellCheck={false}
            onChange={e => { setQuery(e.target.value); setActive(0); setSearchOpen(true); }}
            onFocus={() => setSearchOpen(true)} onKeyDown={onSearchKey} />
          <kbd className="atlas-kbd ws-cmd__slash" aria-hidden>/</kbd>
          {searchOpen && query.trim() && (
            <div className="ws-pop ws-cmd__results">
              {results.length
                ? <ResultList id="ws-search-results" results={results} active={active} onHover={setActive} onChoose={choose}
                    onCompare={compareFromSearch} query={query} />
                : <div className="ws-results__empty">Nothing matches “{query}”.</div>}
            </div>
          )}
          </div>
        </div>

        {establishments && (
          <Link href="/establishments?view=list" className="ws-cmd__chip ws-cmd__chip--count"
            title="Active establishments · with coordinates inside the study area. Opens the list.">
            {counts.total} <span className="muted">establishments ·</span> {counts.mapped} <span className="muted">mapped</span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
          </Link>
        )}
        {establishments && (
          <div className="ws-cmd__menu" ref={classesRef}>
            <button type="button" className="ws-cmd__chip ws-cmd__chip--classes" aria-haspopup="dialog" aria-expanded={classesOpen}
              onClick={() => setClassesOpen(o => !o)}>
              {counts.byClass.filter(c => c.n > 0).length} <span className="muted">types</span>
              <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
            </button>
            {classesOpen && (
              <div className="ws-pop ws-menu" role="dialog" aria-label="Establishment types" style={{ minWidth: 260, color: "var(--atlas-ink)" }}>
                <div className="t-label ws-menu__head">Establishment types · all active</div>
                {counts.byClass.map(c => {
                  const Icon = iconFor(c.k);
                  return (
                    <div key={c.k} className="ws-menu__item" style={{ cursor: "default" }}>
                      <Icon size={16} strokeWidth={1.75} aria-hidden style={{ color: classColor[c.k] }} />
                      <span style={{ flex: 1 }}>{classLabel[c.k]}</span>
                      <span className="t-mono-sm">{c.n}</span>
                    </div>
                  );
                })}
                <div className="ws-menu__item" style={{ cursor: "default" }}>
                  <span className="t-meta">Counts include sites without WCO records. Marker colours follow these types{onExplorer ? " unless the layer menu colours by Gi*" : ""}.</span>
                </div>
              </div>
            )}
          </div>
        )}

        <IconButton className="ws-cmd__mobile-search" icon={mobileSearch ? X : Search}
          label={mobileSearch ? "Close search" : "Search"}
          onClick={() => { setMobileSearch(s => !s); window.setTimeout(() => inputRef.current?.focus(), 0); }} />

        {activeModule?.workspace && ws.layers.length > 0 && (
          <div className="ws-cmd__menu" ref={layersRef}>
            <IconButton icon={Layers} label="Layers" pressed={layersOpen} aria-haspopup="menu" aria-expanded={layersOpen}
              onClick={e => { setLayersOpen(o => !o); focusMenuIfKeyboard(e, () => layersRef.current?.querySelector("[role=menu]") ?? null); }} />
            {layersOpen && (
              <div className="ws-pop ws-menu" role="menu" aria-label="Layers" onKeyDown={onMenuKey}>
                <div className="atlas-label ws-menu__head">Layers</div>
                {ws.layers.map(l => (
                  <button key={l.id} type="button" role="menuitemcheckbox" aria-checked={l.visible} className="ws-menu__item"
                    onClick={() => ws.setLayerVisible(l.id, !l.visible)}>
                    <span className="ws-menu__check">{l.visible && <Check size={ICON.sm} strokeWidth={2} aria-hidden />}</span>
                    <span style={{ flex: 1 }}>{l.label}{l.source && <span className="ws-menu__src">{l.source}</span>}</span>
                  </button>
                ))}
                {onExplorer && <>
                  <div className="atlas-label ws-menu__head">Color by</div>
                  {([["class", "Establishment type"], ["gi", "Hotspot"]] as const).map(([k, label]) => (
                    <button key={k} type="button" role="menuitemradio" aria-checked={ws.markerColor === k} className="ws-menu__item"
                      onClick={() => ws.setMarkerColor(k)}>
                      <span className="ws-menu__check">{ws.markerColor === k && <Check size={ICON.sm} strokeWidth={2} aria-hidden />}</span>
                      <span>{label}</span>
                    </button>
                  ))}
                </>}
              </div>
            )}
          </div>
        )}
        {/* Views without map layers keep the slot (disabled) so the bar does not shift between modules. */}
        {!(activeModule?.workspace && ws.layers.length > 0) && (
          <IconButton icon={Layers} label="Layers: this view has no map layers" aria-disabled="true"
            className="ws-cmd__layers-off" onClick={e => e.preventDefault()} />
        )}

        <IconButton className="ws-cmd__palette" icon={Command} label="Command palette (Ctrl+K)" onClick={() => setPaletteOpen(true)} />

        <div className="ws-cmd__menu" ref={userRef}>
          <button type="button" className="ws-cmd__avatar" aria-label={`Account: ${user.full_name}`} aria-haspopup="menu"
            aria-expanded={userOpen} onClick={e => { setUserOpen(o => !o); focusMenuIfKeyboard(e, () => userRef.current?.querySelector("[role=menu]") ?? null); }}>{initials}</button>
          {userOpen && (
            <div className="ws-pop ws-menu" role="menu" aria-label="Account" style={{ right: 0 }} onKeyDown={onMenuKey}>
              <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--atlas-line)" }}>
                <div style={{ fontWeight: 600 }}>{user.full_name}</div>
                <div className="t-meta">{user.email} · <span style={{ textTransform: "capitalize" }}>{user.role}</span></div>
              </div>
              <button type="button" role="menuitem" className="ws-menu__item" onClick={() => {
                setUserOpen(false);
                void navigator.clipboard?.writeText(window.location.href).then(() => toast("Link to this view copied.", "success"),
                  () => toast("Clipboard unavailable in this browser.", "warning"));
              }}>
                <Link2 size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden /> Copy link to this view
              </button>
              <button type="button" role="menuitem" className="ws-menu__item" onClick={() => { setUserOpen(false); openHelp("labels"); }}>
                <HelpCircle size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden /> <span style={{ flex: 1 }}>Help &amp; labels</span>
                <kbd className="atlas-kbd" aria-hidden>?</kbd>
              </button>
              <button type="button" role="menuitem" className="ws-menu__item" onClick={() => { setUserOpen(false); setPwOpen(true); }}>
                <KeyRound size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden /> Change password
              </button>
              <button type="button" role="menuitem" className="ws-menu__item" onClick={signOut}>
                <LogOut size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden /> Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      {paletteOpen && (
        <Palette onClose={() => setPaletteOpen(false)}
          data={{ establishments: establishments ?? [], modules, actions: globalActions }} onChoose={choose} />
      )}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </>
  );
}

function Palette({ onClose, data, onChoose }: {
  onClose: () => void;
  data: Parameters<typeof search>[1];
  onChoose: (r: SearchResult) => void;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const results = useMemo(() => search(q, data, { includeActions: true, limitPerGroup: 8 }), [q, data]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  return (
    <div className="ws-palette-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="atlas ws-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="ws-palette__input">
          <Command size={ICON.md} strokeWidth={ICON.stroke} aria-hidden style={{ color: "var(--atlas-ink-soft)" }} />
          <input ref={input} value={q} placeholder="Type a command, module, establishment or barangay"
            role="combobox" aria-expanded aria-controls="ws-palette-results" aria-label="Command"
            aria-activedescendant={results[active] ? `ws-palette-results-${active}` : undefined}
            onChange={e => { setQ(e.target.value); setActive(0); }}
            onKeyDown={e => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(results.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
              else if (e.key === "Enter" && results[active]) { e.preventDefault(); onChoose(results[active]); }
              else if (e.key === "Escape") { e.preventDefault(); onClose(); }
            }} />
          <kbd className="atlas-kbd">Esc</kbd>
        </div>
        <div className="ws-palette__body">
          {results.length
            ? <ResultList id="ws-palette-results" results={results} active={active} onHover={setActive} onChoose={onChoose} query={q} />
            : <div className="ws-results__empty">Nothing matches “{q}”.</div>}
        </div>
      </div>
    </div>
  );
}
