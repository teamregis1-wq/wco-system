"use client";

/**
 * Left navigation dock (forest). Icons with tooltips; expands to show labels
 * (remembered). Active module has a mint indicator bar. Only modules the
 * user's role can open are listed. The signed-in account is pinned at the bottom (sign out and change
 * password are in the account menu, Settings and, on phones, More). On phones it becomes a
 * bottom tab bar with the primary modules plus "More" (CSS).
 */
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight, HelpCircle, KeyRound, LogOut, MoreHorizontal } from "lucide-react";
import { openHelp } from "@/components/workspace/HelpPanel";
import { useAuth } from "@/lib/auth-context";
import { MODULES, moduleForPath } from "@/lib/ui/workspace-modules";
import { layout } from "@/lib/ui/tokens";
import { ICON } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { focusMenuIfKeyboard, onMenuKey } from "@/components/ui/menu-keys";
import ChangePasswordModal from "@/components/auth/ChangePasswordModal";

const KEY = "atlas.dock.expanded";
const EXPANDED_W = 208;

export default function NavDock() {
  const { user, can, signOut } = useAuth();
  const pathname = usePathname();
  const active = moduleForPath(pathname);
  const [expanded, setExpanded] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => { setMoreOpen(false); }, [pathname]);

  useEffect(() => {
    try { setExpanded(localStorage.getItem(KEY) === "1"); } catch { /* ignore */ }
  }, []);

  // Floating panels keep clear of the dock: publish its width as the safe left inset.
  useEffect(() => {
    const w = (expanded ? EXPANDED_W : layout.dockW - layout.gap) + layout.gap * 2;
    document.documentElement.style.setProperty("--atlas-safe-left", `${w}px`);
    try { localStorage.setItem(KEY, expanded ? "1" : "0"); } catch { /* ignore */ }
  }, [expanded]);

  if (!user) return null;
  const modules = MODULES.filter(m => can(m.requires));
  const initials = user.full_name.split(/\s+/).map(p => p[0]).slice(0, 2).join("").toUpperCase();

  function item(label: string, node: React.ReactNode) {
    return expanded ? node : <Tooltip content={label} side="right">{node}</Tooltip>;
  }

  return (
    <nav className="atlas ws-dock" data-expanded={expanded} aria-label="Modules">
      <ul className="ws-dock__list">
        {modules.map((m, i) => {
          const isActive = active?.id === m.id;
          const Icon = m.icon;
          const newGroup = i === 0 || modules[i - 1].group !== m.group;
          return (
            <Fragment key={m.id}>
            {newGroup && i > 0 && <li className="ws-dock__group ws-dock__secondary" aria-hidden />}
            {newGroup && <li className="ws-dock__grouplabel ws-dock__secondary" aria-hidden>{m.group}</li>}
            <li className={m.primary ? undefined : "ws-dock__secondary"}>
              {item(m.label, (
                <Link href={m.href} className="ws-dock__item" aria-current={isActive ? "page" : undefined}
                  aria-label={expanded && !m.short ? undefined : m.label}>
                  <Icon size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
                  <span className="ws-dock__label">
                    {m.short ? <><span className="ws-dock__full">{m.label}</span><span className="ws-dock__short" aria-hidden>{m.short}</span></> : m.label}
                  </span>
                </Link>
              ))}
            </li>
            </Fragment>
          );
        })}
        {/* Phones: the tab bar shows the primary modules; the rest and the account are under More. */}
        <li className="ws-dock__more">
          <button type="button" className="ws-dock__item" aria-expanded={moreOpen} aria-haspopup="menu"
            aria-current={active && !active.primary ? "page" : undefined}
            onClick={e => { setMoreOpen(o => !o); focusMenuIfKeyboard(e, () => document.querySelector(".ws-dock__sheet")); }}>
            <MoreHorizontal size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden /><span className="ws-dock__label">More</span>
          </button>
        </li>
      </ul>
      {moreOpen && (
        <div className="ws-pop ws-dock__sheet" role="menu" aria-label="More modules and account" onKeyDown={onMenuKey}>
          {modules.filter(m => !m.primary).map(m => {
            const Icon = m.icon;
            return (
              <Link key={m.id} href={m.href} role="menuitem" className="ws-menu__item" aria-current={active?.id === m.id ? "page" : undefined}
                onClick={() => setMoreOpen(false)}>
                <Icon size={ICON.md} strokeWidth={ICON.stroke} aria-hidden /> {m.label}
              </Link>
            );
          })}
          <button type="button" role="menuitem" className="ws-menu__item" onClick={() => { setMoreOpen(false); openHelp("labels"); }}>
            <HelpCircle size={ICON.md} strokeWidth={ICON.stroke} aria-hidden /> Help &amp; labels
          </button>
          <div className="ws-menu__head atlas-label">{user.full_name} · {user.role}</div>
          <button type="button" role="menuitem" className="ws-menu__item" onClick={() => { setMoreOpen(false); setPwOpen(true); }}>
            <KeyRound size={ICON.md} strokeWidth={ICON.stroke} aria-hidden /> Change password
          </button>
          <button type="button" role="menuitem" className="ws-menu__item" onClick={signOut}>
            <LogOut size={ICON.md} strokeWidth={ICON.stroke} aria-hidden /> Sign out
          </button>
        </div>
      )}

      <div className="ws-dock__foot">
        {item(expanded ? "" : `${user.full_name} · ${user.role}`, (
          <div className="ws-dock__user" aria-label={`Signed in as ${user.full_name}, ${user.role}`}>
            <span className="ws-dock__avatar" aria-hidden>{initials}</span>
            <span className="ws-dock__label">
              <span style={{ display: "block", fontWeight: 600 }}>{user.full_name}</span>
              <span style={{ display: "block", fontSize: 12, opacity: 0.8, textTransform: "capitalize" }}>{user.role}</span>
            </span>
          </div>
        ))}
        {/* Sign out lives in the account menu (avatar, top right), the command palette and, on phones, More:
            one click away from the Collapse toggle it was too easy to hit by accident. */}
        <button type="button" className="ws-dock__item ws-dock__toggle" onClick={() => setExpanded(e => !e)}
          aria-label={expanded ? "Collapse navigation" : "Expand navigation"} aria-expanded={expanded}>
          {expanded ? <ChevronsLeft size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />
                    : <ChevronsRight size={ICON.lg} strokeWidth={ICON.stroke} aria-hidden />}
          <span className="ws-dock__label">Collapse</span>
        </button>
      </div>
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </nav>
  );
}
