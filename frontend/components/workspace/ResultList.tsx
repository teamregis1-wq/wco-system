"use client";

/** Grouped search results with an active (keyboard-highlighted) row. ARIA listbox. Matches are highlighted. */
import { Building2, CornerDownLeft, Map as MapIcon, MapPin, MapPinned, Star, Zap } from "lucide-react";
import { iconFor } from "@/lib/establishments/class-meta";
import { classColor } from "@/lib/ui/tokens";
import { ICON } from "@/components/ui/icon";
import { Highlight } from "@/components/ui/Highlight";
import { GROUP_LABEL, type SearchResult } from "@/components/workspace/search";

const KIND_ICON = { establishment: Building2, barangay: MapPinned, module: MapIcon, action: Zap, place: MapPin } as const;

interface Props {
  id: string;
  results: SearchResult[];
  active: number;
  onHover: (i: number) => void;
  onChoose: (r: SearchResult) => void;
  /** Establishment rows get a star button that pins them to Compare (also Shift+Enter). */
  onCompare?: (r: Extract<SearchResult, { kind: "establishment" }>) => void;
  /** The text typed, for highlighting matched characters. */
  query?: string;
}

export default function ResultList({ id, results, active, onHover, onChoose, onCompare, query = "" }: Props) {
  let lastKind: SearchResult["kind"] | null = null;
  return (
    <ul id={id} role="listbox" className="ws-results" aria-label="Search results">
      {results.map((r, i) => {
        const header = r.kind !== lastKind;
        lastKind = r.kind;
        const Icon = r.kind === "action" && r.action.icon ? r.action.icon
          : r.kind === "establishment" ? iconFor(r.item.type) : KIND_ICON[r.kind];
        return (
          <li key={r.id} role="presentation">
            {header && <div className="atlas-label ws-results__group" role="presentation">{GROUP_LABEL[r.kind]}</div>}
            <div id={`${id}-${i}`} role="option" aria-selected={i === active} className="ws-results__row"
              onMouseMove={() => onHover(i)} onMouseDown={e => { e.preventDefault(); onChoose(r); }}>
              <Icon size={ICON.md} strokeWidth={ICON.stroke} aria-hidden
                style={{ color: r.kind === "establishment" ? classColor[r.item.type] ?? "var(--atlas-ink-soft)" : "var(--atlas-ink-soft)", flexShrink: 0 }} />
              <span className="ws-results__title"><Highlight text={r.title} query={query} /></span>
              <span className="ws-results__detail">
                {r.kind === "establishment" ? <Highlight text={r.detail} query={query} /> : r.detail}
              </span>
              {r.kind === "action" && r.action.shortcut && <kbd className="atlas-kbd">{r.action.shortcut}</kbd>}
              {r.kind === "establishment" && onCompare && (
                <button type="button" className="atlas-btn atlas-btn--sm atlas-btn--ghost atlas-btn--icon" tabIndex={-1}
                  aria-label={`Pin ${r.title} to compare`} title="Pin to compare (Shift+Enter)"
                  onMouseDown={e => { e.preventDefault(); e.stopPropagation(); onCompare(r); }}>
                  <Star size={16} strokeWidth={1.75} aria-hidden />
                </button>
              )}
              {i === active && <CornerDownLeft size={ICON.sm} strokeWidth={ICON.stroke} aria-hidden style={{ color: "var(--atlas-ink-soft)" }} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
