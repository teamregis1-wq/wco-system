/**
 * WCO quality profile and biodiesel potential: thesis reference values (Results and Discussion, §4.6–4.8).
 *
 * Nine physical WCO samples, three per establishment category, each with its laboratory properties
 * (§4.6: Tables 4.6.1, 4.6.3, 4.6.4) and its own CHEMCAD 8.1.1 simulation (§4.7–4.8: Tables 4.7.7,
 * 4.8.2, 4.8.4, 4.8.5). A category's reference range is the minimum–maximum over its three samples.
 *
 * Estimates keep each sample's laboratory density paired with that same sample's CHEMCAD yield
 * (methyl oleate in the ester-rich product per mass of WCO feed), then report the lowest and highest of
 * the three paired results. Nothing here is a measurement of a specific ATLAS establishment.
 */

export type SampleCategory = "fried_food" | "fast_food" | "cafe_restaurant";

export interface WcoSample {
  code: string;
  category: SampleCategory;
  /** Recorded density, g/mL (Table 4.6.4; nominal 25 mL pycnometer). */
  density: number;
  /** FFA, % as oleic acid (Table 4.6.1, result). */
  ffa: number;
  /** Dynamic viscosity at 25 °C, mPa·s (Table 4.6.3, result). */
  viscosity: number;
  /** Final methyl oleate yield, % of WCO feed mass (Table 4.8.2). */
  yieldPct: number;
  /** Simulated methyl oleate mass fraction in the ester-rich product, wt% (Table 4.8.4). */
  esterPct: number;
  /** Theoretical acid number from residual oleic acid, mg KOH/g (Table 4.8.5). */
  acidNumber: number;
}

export const WCO_SAMPLES: readonly WcoSample[] = [
  { code: "CS01", category: "fried_food", density: 1.072568, ffa: 1.35, viscosity: 77.40, yieldPct: 83.6522, esterPct: 98.6645, acidNumber: 2.6527 },
  { code: "CS02", category: "fried_food", density: 0.907672, ffa: 0.88, viscosity: 85.20, yieldPct: 84.1260, esterPct: 99.1195, acidNumber: 1.7489 },
  { code: "CS03", category: "fried_food", density: 0.960816, ffa: 0.97, viscosity: 82.35, yieldPct: 84.0385, esterPct: 99.0370, acidNumber: 1.9129 },
  { code: "FF01", category: "fast_food", density: 0.991924, ffa: 4.70, viscosity: 112.05, yieldPct: 80.3128, esterPct: 95.6336, acidNumber: 8.6728 },
  { code: "FF02", category: "fast_food", density: 1.056756, ffa: 4.64, viscosity: 86.30, yieldPct: 80.3775, esterPct: 95.6885, acidNumber: 8.5637 },
  { code: "FF03", category: "fast_food", density: 0.904464, ffa: 1.92, viscosity: 91.30, yieldPct: 83.0848, esterPct: 98.1249, acidNumber: 3.7242 },
  { code: "CR01", category: "cafe_restaurant", density: 0.899328, ffa: 1.45, viscosity: 80.45, yieldPct: 83.5479, esterPct: 98.5650, acidNumber: 2.8504 },
  { code: "CR02", category: "cafe_restaurant", density: 0.934492, ffa: 1.46, viscosity: 81.90, yieldPct: 83.5448, esterPct: 98.5617, acidNumber: 2.8567 },
  { code: "CR03", category: "cafe_restaurant", density: 1.038204, ffa: 1.46, viscosity: 84.70, yieldPct: 83.5514, esterPct: 98.5680, acidNumber: 2.8442 },
];

export const CATEGORY_LABEL: Record<SampleCategory, string> = {
  fried_food: "Fried Food Establishments",
  fast_food: "Fast Food",
  cafe_restaurant: "Café and Restaurant",
};

/** ATLAS establishment type → thesis sample category ("restaurant" is the thesis's Café and Restaurant). */
export const TYPE_TO_CATEGORY: Record<string, SampleCategory> = {
  fried_food: "fried_food",
  fast_food: "fast_food",
  restaurant: "cafe_restaurant",
};

export interface Range { min: number; max: number }

const span = (xs: number[]): Range => ({ min: Math.min(...xs), max: Math.max(...xs) });

export interface CategoryReference {
  category: SampleCategory;
  label: string;
  samples: WcoSample[];
  density: Range;
  ffa: Range;
  viscosity: Range;
  yieldPct: Range;
  esterPct: Range;
  acidNumber: Range;
}

export function categoryReference(category: SampleCategory): CategoryReference {
  const samples = WCO_SAMPLES.filter(s => s.category === category);
  return {
    category, label: CATEGORY_LABEL[category], samples,
    density: span(samples.map(s => s.density)),
    ffa: span(samples.map(s => s.ffa)),
    viscosity: span(samples.map(s => s.viscosity)),
    yieldPct: span(samples.map(s => s.yieldPct)),
    esterPct: span(samples.map(s => s.esterPct)),
    acidNumber: span(samples.map(s => s.acidNumber)),
  };
}

/** The reference for an ATLAS establishment type, or null for a type the thesis did not sample. */
export function referenceForType(type: string | null | undefined): CategoryReference | null {
  const c = type ? TYPE_TO_CATEGORY[type] : undefined;
  return c ? categoryReference(c) : null;
}

export interface BiodieselEstimate {
  /** WCO mass, kg: volume (L) × density (g/mL); 1 L × 1 g/mL = 1 kg. */
  massKg: Range;
  /** Methyl oleate-equivalent production, kg: each sample's mass × that sample's yield / 100. */
  productionKg: Range;
}

export interface SampleEstimate {
  sample: WcoSample;
  /** volume × this sample's density, kg. */
  massKg: number;
  /** that mass × this sample's final methyl oleate yield / 100, kg. */
  productionKg: number;
}

/** The estimate for each of the category's samples (density and yield of the same sample). Volume ≥ 0 litres. */
export function sampleEstimates(volumeL: number, ref: CategoryReference): SampleEstimate[] {
  const v = Math.max(0, volumeL);
  return ref.samples.map(sample => {
    const massKg = v * sample.density;
    return { sample, massKg, productionKg: massKg * (sample.yieldPct / 100) };
  });
}

/** Paired estimate over the category's three samples: the lowest and highest of sampleEstimates. */
export function estimateBiodiesel(volumeL: number, ref: CategoryReference): BiodieselEstimate {
  const per = sampleEstimates(volumeL, ref);
  return { massKg: span(per.map(p => p.massKg)), productionKg: span(per.map(p => p.productionKg)) };
}
