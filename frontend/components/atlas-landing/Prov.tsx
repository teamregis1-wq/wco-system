/**
 * Provenance tag: says where a figure or picture comes from, next to it (PRODUCT.md: provenance on every
 * number). The title gives the one-line meaning on hover; the text itself is the label.
 */
export type ProvTag = "CATALOG" | "SYNTHETIC" | "MODELED" | "FORECAST" | "ROAD" | "STRAIGHT" | "SIMULATED" | "SCHEMATIC" | "ILLUSTRATION" | "METHOD";

const MEANING: Record<ProvTag, string> = {
  CATALOG: "From the establishment registry: 368 food establishments mapped from OpenStreetMap; type, barangay and location only, no volumes",
  SYNTHETIC: "Generated for this study, not measured",
  MODELED: "Computed by an analysis method in the workspace",
  FORECAST: "Produced by the LSTM forecast model",
  ROAD: "Measured on OSRM road distances in the workspace",
  STRAIGHT: "Straight-line distance between mapped locations, not road distance",
  SIMULATED: "CHEMCAD 8.1.1 process simulation of the study's laboratory WCO samples, not a fuel test",
  SCHEMATIC: "Shows how a method works; no data values",
  ILLUSTRATION: "A picture of an idea, not data",
  METHOD: "A setting of the method, not a result",
};

export function Prov({ tag }: { tag: ProvTag }) {
  return <span className="al-prov" data-tag={tag.toLowerCase().replace(" ", "-")} title={MEANING[tag]}>{tag}</span>;
}
