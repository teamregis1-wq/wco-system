/**
 * Search index for the command bar and palette: establishments (name, code,
 * class, address, barangay), barangays, modules and implemented actions.
 * Matching: every query word must appear (case/diacritic-insensitive);
 * results that start with the query rank first.
 */
import type { EstablishmentRow } from "@/lib/data";
import { classLabel } from "@/lib/ui/tokens";
import type { WorkspaceModule } from "@/lib/ui/workspace-modules";
import type { PaletteAction } from "@/components/workspace/WorkspaceContext";

export type SearchResult =
  | { kind: "establishment"; id: string; title: string; detail: string; item: EstablishmentRow }
  | { kind: "barangay"; id: string; title: string; detail: string; name: string; members: EstablishmentRow[] }
  | { kind: "module"; id: string; title: string; detail: string; module: WorkspaceModule }
  | { kind: "action"; id: string; title: string; detail: string; action: PaletteAction }
  | { kind: "place"; id: string; title: string; detail: string; lat: number; lng: number };

export const GROUP_LABEL: Record<SearchResult["kind"], string> = {
  establishment: "Establishments", barangay: "Barangays", module: "Modules", action: "Actions", place: "Places · OpenStreetMap",
};

export function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function score(haystack: string, title: string, words: string[]): number {
  if (!words.every(w => haystack.includes(w))) return -1;
  const t = norm(title);
  return t.startsWith(words.join(" ")) ? 3 : words.some(w => t.startsWith(w)) ? 2 : 1;
}

export function search(
  query: string,
  data: { establishments: EstablishmentRow[]; modules: WorkspaceModule[]; actions: PaletteAction[] },
  opts: { limitPerGroup?: number; includeActions?: boolean } = {},
): SearchResult[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const limit = opts.limitPerGroup ?? 6;
  const ranked = <T,>(items: T[], hay: (t: T) => string, title: (t: T) => string) =>
    items.map(i => ({ i, s: words.length ? score(norm(hay(i)), title(i), words) : 0 }))
         .filter(x => x.s >= 0).sort((a, b) => b.s - a.s).map(x => x.i);

  const out: SearchResult[] = [];
  if (words.length) {
    for (const e of ranked(data.establishments,
      e => `${e.name} ${e.wco_code} ${classLabel[e.type] ?? e.type} ${e.address ?? ""} ${e.barangay ?? ""}`, e => e.name).slice(0, limit)) {
      out.push({ kind: "establishment", id: `e${e.id}`, title: e.name, item: e,
                 detail: [classLabel[e.type] ?? e.type, e.barangay, e.wco_code].filter(Boolean).join(" · ") });
    }
    const byBrgy = new Map<string, EstablishmentRow[]>();
    data.establishments.forEach(e => { if (e.barangay) byBrgy.set(e.barangay, [...(byBrgy.get(e.barangay) ?? []), e]); });
    for (const [name, members] of ranked(Array.from(byBrgy.entries()), ([n]) => `brgy barangay ${n}`, ([n]) => n).slice(0, 4)) {
      out.push({ kind: "barangay", id: `b${name}`, title: `Brgy. ${name}`, name, members,
                 detail: `${members.length} establishment${members.length === 1 ? "" : "s"}` });
    }
  }
  for (const m of ranked(data.modules, m => `${m.label} ${m.description}`, m => m.label)) {
    out.push({ kind: "module", id: `m${m.id}`, title: m.label, detail: m.description, module: m });
  }
  if (opts.includeActions || words.length) {
    for (const a of ranked(data.actions, a => `${a.label} ${a.group}`, a => a.label).slice(0, words.length ? limit : 50)) {
      out.push({ kind: "action", id: `a${a.id}`, title: a.label, detail: a.group, action: a });
    }
  }
  return out;
}
