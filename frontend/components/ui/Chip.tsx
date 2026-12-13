"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Tooltip } from "@/components/ui/Tooltip";

interface ChipProps {
  children: ReactNode;
  /** Colour dot before the label (e.g. an establishment class). */
  swatch?: string;
  /** Toggle chips: rendered as a button with aria-pressed. */
  selected?: boolean;
  onClick?: () => void;
  /** Shows a remove (×) button. */
  onRemove?: () => void;
  removeLabel?: string;
}

/** Filter / tag chip. Clickable when `onClick` is set, removable when `onRemove` is set. */
export function Chip({ children, swatch, selected, onClick, onRemove, removeLabel }: ChipProps) {
  const inner = (
    <>
      {swatch && <span className="atlas-chip__swatch" style={{ background: swatch }} aria-hidden />}
      {children}
    </>
  );
  if (onClick) {
    return (
      <span style={{ display: "inline-flex" }}>
        <button type="button" className="atlas-chip" aria-pressed={selected} onClick={onClick}>{inner}</button>
        {onRemove && <RemoveButton onRemove={onRemove} label={removeLabel ?? "Remove"} />}
      </span>
    );
  }
  return (
    <span className={`atlas-chip${selected ? " atlas-chip--selected" : ""}`}>
      {inner}
      {onRemove && <RemoveButton onRemove={onRemove} label={removeLabel ?? "Remove"} />}
    </span>
  );
}

function RemoveButton({ onRemove, label }: { onRemove: () => void; label: string }) {
  return (
    <button type="button" className="atlas-chip__remove" onClick={onRemove} aria-label={label} title={label}>
      <X size={11} strokeWidth={2} aria-hidden />
    </button>
  );
}

// ── Provenance ───────────────────────────────────────────────────────────────

export type Provenance = "modeled" | "forecast" | "road" | "straight" | "mixed" | "estimate" | "lab" | "simulated";

/** What each provenance label means. Shown as the chip's tooltip and read by screen readers. */
export const PROVENANCE: Record<Provenance, { label: string; explain: string }> = {
  modeled:  { label: "MODELED",  explain: "Synthetic estimate generated for this study, not a measurement." },
  forecast: { label: "FORECAST", explain: "Prediction from the LSTM model trained on the weekly records." },
  road:     { label: "ROAD",     explain: "Distance or time along the OpenStreetMap road network (OSRM)." },
  straight: { label: "STRAIGHT", explain: "Straight-line (geodesic) distance, not road distance." },
  mixed:    { label: "MIXED",    explain: "Road distance (OSRM) where a road route was found; the other legs are straight-line distance." },
  estimate: { label: "ESTIMATE", explain: "Depends on assumptions entered by you (e.g. a capacity or speed)." },
  lab:       { label: "LAB REFERENCE", explain: "Range of the three laboratory WCO samples of this establishment category (thesis §4.6), not a measurement of this establishment." },
  simulated: { label: "SIMULATED", explain: "CHEMCAD 8.1.1 process simulation of the three category samples (thesis §4.7–4.8), not a laboratory fuel test." },
};

/** Small, consistent provenance chip: MODELED · FORECAST · ROAD · STRAIGHT · MIXED · ESTIMATE · LAB REFERENCE · SIMULATED. */
export function ProvenanceChip({ kind, detail }: { kind: Provenance; detail?: string }) {
  const p = PROVENANCE[kind];
  const text = detail ? `${p.explain} ${detail}` : p.explain;
  return (
    <Tooltip content={<><strong>{p.label}</strong>: {text}</>}>
      <span className="atlas-prov" data-kind={kind} tabIndex={0} aria-label={`${p.label}: ${text}`}>{p.label}</span>
    </Tooltip>
  );
}
