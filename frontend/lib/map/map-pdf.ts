/** Ask the GIS Explorer's MapPdf component to print the current map (SSR-safe: no Leaflet here). */
export const MAP_PDF_EVENT = "atlas:map-pdf";
export function requestMapPdf() { window.dispatchEvent(new Event(MAP_PDF_EVENT)); }

/** The map's layer tile asks the GIS Explorer to open its full Layers panel. */
export const OPEN_LAYERS_EVENT = "atlas:open-layers";
