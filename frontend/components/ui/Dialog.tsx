"use client";

/**
 * Modal dialog: dimmed backdrop, focus moves into the dialog and returns to the
 * opener on close, Esc closes it (through the shared panel stack, so only the
 * top-most surface reacts), Tab stays inside.
 */
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { registerPanel } from "@/lib/ui/panel-stack";
import { Button, IconButton } from "@/components/ui/Button";

export function Dialog({ title, subtitle, onClose, children, width = 460 }: {
  title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; width?: number;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const unregister = registerPanel(`dialog-${id}`, () => closeRef.current());
    const first = box.current?.querySelector<HTMLElement>("input, select, textarea, button:not([data-close])");
    (first ?? box.current)?.focus();
    return () => { unregister(); opener?.focus?.(); };
  }, [id]);

  function trap(e: React.KeyboardEvent) {
    if (e.key !== "Tab" || !box.current) return;
    const f = Array.from(box.current.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]:not([tabindex='-1'])"));
    if (!f.length) return;
    const [a, b] = [f[0], f[f.length - 1]];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
    else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
  }

  return (
    <div className="atlas ws-dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="ws-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} tabIndex={-1}
        style={{ width: `min(${width}px, calc(100vw - 24px))` }} onKeyDown={trap}>
        <header className="ws-dialog__head">
          <div style={{ minWidth: 0 }}>
            <h2 id={`${id}-t`} className="atlas-h2">{title}</h2>
            {subtitle && <div className="atlas-soft" style={{ marginTop: 2, fontSize: 12 }}>{subtitle}</div>}
          </div>
          <IconButton size="sm" icon={X} label="Close" data-close onClick={onClose} />
        </header>
        <div className="ws-dialog__body">{children}</div>
      </div>
    </div>
  );
}

/** The one modal implementation (alias, so pages can say <Modal>). */
export const Modal = Dialog;

/**
 * Confirmation for consequential actions: states exactly what happens, one confirm button
 * (danger for destructive actions), Cancel returns focus to the opener.
 */
export function ConfirmDialog({ title, children, confirmLabel, tone = "danger", busy = false, onConfirm, onCancel }: {
  title: ReactNode; children: ReactNode; confirmLabel: string; tone?: "danger" | "primary";
  busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Dialog title={title} onClose={onCancel} width={420}>
      <div className="confirm__body">{children}</div>
      <div className="confirm__foot">
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button variant={tone} loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}