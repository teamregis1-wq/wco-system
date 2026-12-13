"use client";

/**
 * Page header (Design Update 5), the same in every module:
 *   [Title + count/context in mono] ........ [secondary ActionGroup ⋯] [PRIMARY]
 * One primary action per view (emerald). Secondary actions are smaller and grouped;
 * less-used ones go in the "⋯" OverflowMenu.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { ICON, type IconType } from "@/components/ui/icon";

export interface Action {
  id: string;
  label: string;
  icon?: IconType;
  onClick: () => void;
  disabled?: boolean;
  /** Destructive (menu items only): shown in the danger colour. */
  danger?: boolean;
  /** Explains a disabled action. */
  title?: string;
}

/** "⋯" menu for less-used actions. Arrow keys move, Esc and outside clicks close. */
export function OverflowMenu({ items, label = "More actions", align = "right", trigger }: {
  items: Action[]; label?: string; align?: "left" | "right";
  /** A small text button (e.g. "Export") instead of the "⋯" icon button. */
  trigger?: { label: string; icon?: IconType };
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>("button")?.focus(); } };
    document.addEventListener("mousedown", onDown); window.addEventListener("keydown", onKey, true);
    box.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey, true); };
  }, [open]);
  if (!items.length) return null;
  const move = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = Array.from(box.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []);
    const i = list.indexOf(document.activeElement as HTMLElement);
    list[(i + (e.key === "ArrowDown" ? 1 : list.length - 1)) % list.length]?.focus();
  };
  return (
    <div className="ovf" ref={box}>
      {trigger
        ? <Button size="sm" icon={trigger.icon} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>{trigger.label}</Button>
        : <IconButton size="sm" variant="secondary" icon={MoreHorizontal} label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id}
            onClick={() => setOpen(o => !o)} />}
      {open && (
        <div id={id} className="ws-pop ovf__menu" role="menu" aria-label={label} data-align={align} onKeyDown={move}>
          {items.map(a => (
            <button key={a.id} type="button" role="menuitem" className="ws-menu__item" disabled={a.disabled} title={a.title}
              data-danger={a.danger || undefined} onClick={() => { setOpen(false); a.onClick(); }}>
              {a.icon && <a.icon size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden />}<span>{a.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Secondary actions: small buttons in one toolbar, with overflow in a "⋯" menu. */
export function ActionGroup({ actions = [], overflow = [], label = "Actions", children }: {
  actions?: Action[]; overflow?: Action[]; label?: string;
  /** Extra controls in the group (e.g. an OverflowMenu with a text trigger). */
  children?: ReactNode;
}) {
  if (!actions.length && !overflow.length && !children) return null;
  return (
    <div className="act-group" role="toolbar" aria-label={label}>
      {actions.map(a => (
        <Button key={a.id} size="sm" icon={a.icon} disabled={a.disabled} title={a.title} onClick={a.onClick}>{a.label}</Button>
      ))}
      {children}
      <OverflowMenu items={overflow} />
    </div>
  );
}

export function PageHeader({ title, context, secondary, primary, children }: {
  title: ReactNode;
  /** Count or context, set in mono (e.g. "120 · 120 mapped"). */
  context?: ReactNode;
  /** Usually an <ActionGroup>. */
  secondary?: ReactNode;
  /** The ONE primary action of the view (a primary <Button>). */
  primary?: ReactNode;
  /** Optional row under the title (e.g. a SegmentedControl). */
  children?: ReactNode;
}) {
  return (
    <header className="pg-head">
      <div className="pg-head__row">
        <div className="pg-head__title">
          <h1 className="atlas-h2">{title}</h1>
          {context != null && <span className="pg-head__ctx">{context}</span>}
        </div>
        {(secondary || primary) && <div className="pg-head__actions">{secondary}{primary}</div>}
      </div>
      {children && <div className="pg-head__sub">{children}</div>}
    </header>
  );
}
