/**
 * The ATLAS cycle, from frying pan to the biodiesel study. Every statement is a property of the system as
 * built (PRODUCT.md, backend services); the CHEMCAD stage is the study's process simulation of laboratory
 * samples, which ATLAS uses as reference values (lib/forecast/biodiesel-reference.ts) but does not run.
 */
export type Tag = "SYNTHETIC" | "CATALOG" | "MODELED" | "FORECAST" | "ROAD" | "SIMULATED";
export interface CycleStage { id: string; title: string; href: string | null; module: string | null; tag: Tag; text: string; io: [string, string] }

export const STAGES: CycleStage[] = [
  {
    id: "generation", title: "WCO generation", href: "/generation", module: "WCO Generation", tag: "SYNTHETIC",
    text: "Restaurants, fast-food outlets and fried-food establishments produce used cooking oil every week. ATLAS keeps it as litres per week for each establishment: 156 weeks each, every quantity synthetic, built from published generation rates.",
    io: ["Weekly records", "Generation by site, class and barangay"],
  },
  {
    id: "profiling", title: "Establishment profiling", href: "/establishments", module: "Establishments", tag: "CATALOG",
    text: "Each source gets a profile: type, barangay, address, location, business hours, seating capacity, consent and data source. The registry holds 368 food establishments of Batangas City, mapped from OpenStreetMap.",
    io: ["OpenStreetMap list, imports", "One registry every module reads"],
  },
  {
    id: "gis", title: "GIS analysis", href: "/explorer", module: "GIS Explorer", tag: "MODELED",
    text: "Getis-Ord Gi* with FDR correction tests where generation clusters, and KDE shows where it concentrates. Gi* scores are relative z-scores; KDE shows concentration, not significance.",
    io: ["Registry + weekly generation", "Hot / cold spot classes, density surface"],
  },
  {
    id: "forecast", title: "LSTM forecasting", href: "/forecasting", module: "Forecasting", tag: "FORECAST",
    text: "A recursive LSTM reads each establishment's last 12 weeks and forecasts 13 weeks ahead. It retrains in batch when records change and is checked against naive baselines.",
    io: ["12-week history per site", "13-week forecast per site and city-wide"],
  },
  {
    id: "routes", title: "Route optimization", href: "/routes", module: "Route Optimization", tag: "ROAD",
    text: "Establishments are prioritized by estimated WCO and road distance, then the chosen pick-ups are ordered nearest-neighbour on OSRM road distances, optionally within a truck's capacity. It is a heuristic, not guaranteed optimal.",
    io: ["Chosen sites, start point, capacity", "Ordered stops, road route, navigation"],
  },
  {
    id: "chemcad", title: "CHEMCAD simulation", href: "/forecasting", module: "Forecasting", tag: "SIMULATED",
    text: "CHEMCAD 8.1.1 simulates turning nine laboratory WCO samples, three per establishment type, into biodiesel. ATLAS does not run the simulation; Forecasting applies each type's simulated yields to a forecast volume as a category-based estimate.",
    io: ["Lab samples: density, FFA, viscosity", "Methyl oleate yield, ester content, acid number"],
  },
];
