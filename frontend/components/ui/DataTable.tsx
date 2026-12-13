"use client";

/**
 * Dense, accessible data table: sortable columns (aria-sort), centred cells, numeric
 * columns in mono tabular figures, sticky header, optional multi-select
 * (checkbox per row + select-all, Shift-click selects a range), keyboard row
 * activation (Enter/Space), loading and empty states.
 *
 * Not virtualized: the study has ~120 establishments, well within what a plain
 * table renders instantly.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { SkeletonRows } from "@/components/ui/Skeleton";
import { useScrollEdges } from "@/components/ui/scroll-edges";
import { ColumnsMenu, DEFAULT_MAX_COLUMNS, useColumnVisibility, type ColumnChoice } from "@/components/ui/ColumnsMenu";

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Cell content (defaults to String(row[key])). */
  render?: (row: T) => ReactNode;
  /** Value used for sorting; columns without it are not sortable. */
  sortValue?: (row: T) => number | string | null | undefined;
  /** Right-aligned, mono tabular figures. */
  numeric?: boolean;
  width?: number | string;
  /** Accessible header text when `header` is not plain text. */
  label?: string;
  /** Hidden until switched on from the Columns menu. */
  defaultHidden?: boolean;
  /** Always shown (cannot be switched off). */
  locked?: boolean;
  /** The ONE emphasised column: light mint column background, bold mono value (Update 5). */
  emphasis?: boolean;
  /** Header line 2: the unit ("L/week", "km", "min"); left empty for unitless columns. */
  unit?: ReactNode;
  /** @deprecated alias of `unit`. */
  sub?: ReactNode;
  /** Defaults: numeric columns end right, everything else starts left. Use "center" only for small controls. */
  align?: "left" | "right" | "center";
  /** Flexible columns: never narrower than this (px). */
  minWidth?: number;
  /** Cell text when no `render` is given (use the lib/format.ts helpers). */
  format?: (row: T) => ReactNode;
  /** (i) tooltip next to the header, outside the sort button (no nested buttons). */
  info?: ReactNode;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string | number;
  caption: string;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  /** Enables row checkboxes. */
  selected?: Set<string | number>;
  onSelectedChange?: (next: Set<string | number>) => void;
  /** Highlighted row (e.g. the one open in the Inspector). */
  activeId?: string | number | null;
  initialSort?: { key: string; dir: "asc" | "desc" };
  maxHeight?: number | string;
  /** Tables with more than 6 columns show the first 6 and a Columns menu (remembered per id; defaults to the caption). */
  columnsId?: string;
  /** Extra controls on the toolbar row (left of the Columns menu). */
  toolbar?: ReactNode;
  /** Muted rows (e.g. inactive records). */
  rowMuted?: (row: T) => boolean;
  /** Scroll the active row into view when it changes. */
  scrollActive?: boolean;
  /** Hover sync with a map: the row hovered elsewhere, and row hover callbacks. */
  hoverId?: string | number | null;
  onRowHover?: (row: T | null) => void;
  /** false: never show the built-in Columns menu (the caller filters columns itself). */
  columnsMenu?: boolean;
}

export function DataTable<T>({
  columns: allColumns, rows, rowId, caption, loading, empty, onRowClick, selected, onSelectedChange,
  activeId, initialSort, maxHeight, columnsId, toolbar, rowMuted, scrollActive, hoverId, onRowHover, columnsMenu,
}: Props<T>) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scrollActive || activeId == null) return;
    wrap.current?.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(String(activeId))}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeId, scrollActive, rows]);
  const choices = useMemo<ColumnChoice[]>(() => allColumns.map((c, i) => ({
    key: c.key, label: c.label ?? (typeof c.header === "string" ? c.header : c.key),
    locked: c.locked ?? i === 0, defaultHidden: c.defaultHidden,
  })), [allColumns]);
  const vis = useColumnVisibility(columnsId ?? caption, choices);
  const manyColumns = allColumns.length > DEFAULT_MAX_COLUMNS;
  const columns = useMemo(() => {
    const shown = manyColumns && columnsMenu !== false ? allColumns.filter(c => vis.visible.has(c.key)) : allColumns;
    // Row actions always render as the LAST column, whatever optional columns are switched on.
    const isAct = (c: Column<T>) => c.key === "actions" || c.key === "act";
    return [...shown.filter(c => !isAct(c)), ...shown.filter(isAct)];
  }, [allColumns, manyColumns, vis.visible, columnsMenu]);
  const [sort, setSort] = useState(initialSort ?? null);
  useScrollEdges(wrap, [columns.length, rows.length, loading]);
  const lastClicked = useRef<number | null>(null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find(c => c.key === sort.key);
    if (!col?.sortValue) return rows;
    const sv = col.sortValue;
    const out = [...rows].sort((a, b) => {
      const x = sv(a), y = sv(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;            // missing values last, either direction
      if (y == null) return -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return sort.dir === "asc" ? c : -c;
    });
    return out;
  }, [rows, columns, sort]);

  function toggleSort(key: string) {
    setSort(prev => (prev?.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  }

  const selectable = !!selected && !!onSelectedChange;
  const allIds = sorted.map(rowId);
  const allSelected = selectable && allIds.length > 0 && allIds.every(id => selected!.has(id));
  const someSelected = selectable && !allSelected && allIds.some(id => selected!.has(id));

  function toggleRow(index: number, shift: boolean) {
    if (!selectable) return;
    const next = new Set(selected);
    const id = allIds[index];
    if (shift && lastClicked.current != null) {
      const [a, b] = [Math.min(lastClicked.current, index), Math.max(lastClicked.current, index)];
      const on = !selected!.has(id);
      for (let i = a; i <= b; i++) { if (on) next.add(allIds[i]); else next.delete(allIds[i]); }
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    lastClicked.current = index;
    onSelectedChange!(next);
  }

  // Column geometry (styles/tables.css): auto layout, every column sized to what its header and cells
  // need; short values stay on one line, long text wraps within a readable width. Alignment: numbers end
  // right (digits line up), text starts left, small controls are centred; header and cells share one side.
  const alignOf = (c: Column<T>): "left" | "right" | "center" => c.align ?? (c.numeric ? "right" : "left");
  // `width` is a column's minimum; the table itself is as wide as its columns need (max-content) and at
  // least as wide as its container, scrolling horizontally inside .atlas-table-wrap when wider.
  const widthOf = (c: Column<T>) => c.width ?? c.minWidth ?? (c.numeric ? 96 : undefined);

  const table = (
    <div ref={wrap} className="atlas-table-wrap" style={{ maxHeight }}>
      <table className="atlas-table dt">
        <caption style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{caption}</caption>
        <colgroup>
          {selectable && <col style={{ width: 44 }} />}
          {columns.map(c => <col key={c.key} style={{ width: widthOf(c) }} />)}
        </colgroup>
        <thead>
          <tr>
            {selectable && (
              <th className="atlas-cell--check" scope="col" data-align="center">
                <label className="atlas-check-hit">
                  <input type="checkbox" aria-label="Select all rows" checked={allSelected}
                    ref={el => { if (el) el.indeterminate = someSelected; }}
                    onChange={() => onSelectedChange!(allSelected ? new Set() : new Set(allIds))} />
                </label>
              </th>
            )}
            {columns.map(c => {
              const active = sort?.key === c.key;
              const ariaSort = active ? (sort!.dir === "asc" ? "ascending" : "descending") : (c.sortValue ? "none" : undefined);
              const Icon = active ? (sort!.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
              const name = c.label ?? (typeof c.header === "string" ? c.header : c.key);
              const unit = c.unit ?? c.sub;
              const label = (
                <span className="th2__label" title={typeof c.header === "string" ? c.header : name}>{c.header}</span>
              );
              // The header sits on the same side as its values. In a centred column the sort arrow and (i)
              // hang in a side slot balanced by an equal empty slot (styles/tables.css), so the label stays centred.
              // The unit line appears only for columns that have a unit.
              const centred = alignOf(c) === "center";
              return (
                <th key={c.key} scope="col" aria-sort={ariaSort} data-emph={c.emphasis || undefined} data-sorted={active || undefined} data-align={alignOf(c)}>
                  <span className="th2">
                    <span className={centred ? "th2__line th2__line--balanced" : "th2__line"}>
                      {centred && <span className="th2__side" aria-hidden />}
                      {c.sortValue ? (
                        <button type="button" className="th2__sort" onClick={() => toggleSort(c.key)} aria-label={`Sort by ${name}`}>
                          {label}
                          <Icon size={12} strokeWidth={2} aria-hidden className="th2__arrow" data-active={active || undefined} />
                        </button>
                      ) : label}
                      <span className="th2__side th2__side--end">{c.info && <span className="th-info">{c.info}</span>}</span>
                    </span>
                    {unit != null && <span className="th2__unit">{unit}</span>}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {!loading && sorted.length > 0 && <tr className="dt-gap" aria-hidden><td colSpan={columns.length + (selectable ? 1 : 0)} /></tr>}
          {!loading && sorted.map((row, i) => {
            const id = rowId(row);
            const isSel = selectable && selected!.has(id);
            return (
              <tr key={id} data-row-id={id} aria-selected={isSel || id === activeId || undefined} data-muted={rowMuted?.(row) || undefined}
                data-hover={hoverId === id || undefined}
                onMouseEnter={onRowHover ? () => onRowHover(row) : undefined}
                onMouseLeave={onRowHover ? () => onRowHover(null) : undefined}
                className={onRowClick ? "atlas-row--click" : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={e => {
                  if ((e.target as HTMLElement).closest("input,button,a,label")) return;
                  onRowClick?.(row);
                }}
                onKeyDown={e => {
                  if (!onRowClick || (e.key !== "Enter" && e.key !== " ")) return;
                  if ((e.target as HTMLElement).tagName === "INPUT") return;
                  e.preventDefault();
                  onRowClick(row);
                }}>
                {selectable && (
                  <td className="atlas-cell--check" data-align="center">
                    {/* The label is the touch target (44 px on phones); the checkbox keeps its native size. */}
                    <label className="atlas-check-hit" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={isSel} aria-label={`Select row ${i + 1}`}
                        onClick={e => { e.stopPropagation(); toggleRow(i, e.shiftKey); }} onChange={() => {}} />
                    </label>
                  </td>
                )}
                {columns.map(c => {
                  const content = c.render ? c.render(row) : c.format ? c.format(row) : String((row as Record<string, unknown>)[c.key] ?? "—");
                  // Plain text (addresses, reasons) wraps within a readable width instead of widening its column.
                  const plain = typeof content === "string" || typeof content === "number";
                  // Long text keeps a readable minimum width (two lines, not a narrow column of single words).
                  const long = plain && String(content).length > 28;
                  return (
                    <td key={c.key} className={c.numeric ? "atlas-cell--num" : undefined} data-emph={c.emphasis || undefined} data-sorted={sort?.key === c.key || undefined} data-align={alignOf(c)}>
                      {plain ? <span className={long ? "dt-text dt-text--long" : "dt-text"} title={String(content)}>{content}</span> : content}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {loading && <SkeletonRows rows={6} columns={columns.length} label={`Loading ${caption}`} />}
      {!loading && sorted.length === 0 && empty}
    </div>
  );  if ((!manyColumns || columnsMenu === false) && !toolbar) return table;
  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {toolbar}
        <span style={{ flex: 1 }} />
        {manyColumns && columnsMenu !== false && <ColumnsMenu cols={choices} visible={vis.visible} onToggle={vis.toggle} onReset={vis.reset} />}
      </div>
      {table}
    </div>
  );
}

/**
 * Name cell (Update 6): full name on up to 2 lines (then ellipsis; the full name is the tooltip),
 * second line = type dot + ID in mono-sm, then at most ONE status indicator (dot or icon with a tooltip).
 */
export function NameCell({ name, id, meta, dotColor, status, children }: {
  name: ReactNode; id?: ReactNode; dotColor?: string;
  /** Words on the second line (type, barangay) in the sans font; `id` is for codes/IDs (mono). */
  meta?: ReactNode;
  /** One small indicator after the ID, e.g. <StatusDot …/>. */
  status?: ReactNode; children?: ReactNode;
}) {
  return (
    <span className="namecell">
      <span className="namecell__name" title={typeof name === "string" ? name : undefined}>{name}</span>
      {(id != null || meta != null || dotColor || status) && (
        <span className="namecell__meta">
          {dotColor && <span className="namecell__dot" style={{ background: dotColor }} aria-hidden />}
          {id != null && <span className="t-mono-sm">{id}</span>}
          {id != null && meta != null && <span aria-hidden>·</span>}
          {meta != null && <span className="namecell__text">{meta}</span>}
          {status}
        </span>
      )}
      {children}
    </span>
  );
}

/** One small status indicator for a table row: a coloured dot with a tooltip (no pills in rows). */
/** One status indicator per row. `showLabel` puts the label text after the dot (Grade, Status columns). */
export function StatusDot({ color, label, showLabel = false }: { color: string; label: string; showLabel?: boolean }) {
  if (showLabel) return <span className="statusdot-l"><span className="statusdot" style={{ background: color }} aria-hidden />{label}</span>;
  return <span className="statusdot" style={{ background: color }} title={label} role="img" aria-label={label} />;
}

/** Inline comparison bar (48 px, placed BEFORE the number, always quieter than it). */
export function BarNumber({ value, max, text }: { value: number | null | undefined; max: number; text: ReactNode }) {
  const pct = value != null && max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className="barnum">
      <span className="barnum__bar" aria-hidden><span style={{ width: `${pct}%` }} /></span>
      <span className="barnum__val">{text}</span>
    </span>
  );
}

/**
 * Header cell for small static .ws-metrics tables (Update 6): the same two-line header as DataTable
 * (label, then unit or an empty line), aligned with its cells. Use <td data-align> to match.
 */
export function MTh({ label, unit, align = "right", width }: { label: ReactNode; unit?: ReactNode; align?: "left" | "right" | "center"; width?: number }) {
  return (
    <th data-align={align} scope="col" style={width ? { width } : undefined}>
      <span className="th2"><span className="th2__line"><span className="th2__label">{label}</span></span>{unit != null && <span className="th2__unit">{unit}</span>}</span>
    </th>
  );
}
