import { describe, expect, it } from "vitest";
import { WCO_SAMPLES, categoryReference, estimateBiodiesel, referenceForType, sampleEstimates } from "../forecast/biodiesel-reference";

describe("per-sample estimates (Calculation details table)", () => {
  it("are the rows the card ranges come from", () => {
    const ref = categoryReference("fast_food");
    const per = sampleEstimates(57, ref);
    expect(per.map(p => [p.sample.code, r2(p.massKg), r2(p.productionKg)])).toEqual([
      ["FF01", 56.54, 45.41], ["FF02", 60.24, 48.42], ["FF03", 51.55, 42.83],
    ]);
    const est = estimateBiodiesel(57, ref);
    expect(est.massKg).toEqual({ min: Math.min(...per.map(p => p.massKg)), max: Math.max(...per.map(p => p.massKg)) });
    expect(est.productionKg).toEqual({ min: Math.min(...per.map(p => p.productionKg)), max: Math.max(...per.map(p => p.productionKg)) });
  });
});

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("thesis reference values (Results and Discussion §4.6–4.8)", () => {
  it("has nine samples, three per category", () => {
    expect(WCO_SAMPLES).toHaveLength(9);
    for (const c of ["fried_food", "fast_food", "cafe_restaurant"] as const) expect(categoryReference(c).samples).toHaveLength(3);
  });

  it("gives the Fast Food ranges stated in the brief", () => {
    const ff = categoryReference("fast_food");
    expect([r4(ff.density.min), r4(ff.density.max)]).toEqual([0.9045, 1.0568]);
    expect([ff.ffa.min, ff.ffa.max]).toEqual([1.92, 4.70]);
    expect([ff.viscosity.min, ff.viscosity.max]).toEqual([86.30, 112.05]);
    expect([r2(ff.esterPct.min), r2(ff.esterPct.max)]).toEqual([95.63, 98.12]);
    expect([r2(ff.acidNumber.min), r2(ff.acidNumber.max)]).toEqual([3.72, 8.67]);
  });

  it("gives the other two categories their own sample ranges", () => {
    const cs = categoryReference("fried_food");
    expect([r4(cs.density.min), r4(cs.density.max)]).toEqual([0.9077, 1.0726]);
    expect([cs.ffa.min, cs.ffa.max]).toEqual([0.88, 1.35]);
    expect([cs.viscosity.min, cs.viscosity.max]).toEqual([77.40, 85.20]);
    const cr = categoryReference("cafe_restaurant");
    expect([r4(cr.density.min), r4(cr.density.max)]).toEqual([0.8993, 1.0382]);
    expect([cr.ffa.min, cr.ffa.max]).toEqual([1.45, 1.46]);
    expect([cr.viscosity.min, cr.viscosity.max]).toEqual([80.45, 84.70]);
  });

  it("matches the thesis category means (Tables 4.6.6 and 4.8.3)", () => {
    expect(r2(mean(categoryReference("fried_food").samples.map(s => s.ffa)))).toBe(1.07);
    expect(r2(mean(categoryReference("fast_food").samples.map(s => s.viscosity)))).toBe(96.55);
    expect(r4(mean(categoryReference("fried_food").samples.map(s => s.yieldPct)))).toBe(83.9389);
    expect(r4(mean(categoryReference("fast_food").samples.map(s => s.esterPct)))).toBe(96.4823);
    expect(r4(mean(categoryReference("cafe_restaurant").samples.map(s => s.yieldPct)))).toBe(83.548);
  });

  it("keeps ester content and acid number consistent with residual oleic acid (Table 4.8.5)", () => {
    for (const s of WCO_SAMPLES) {
      const residual = 100 - s.esterPct;
      expect(Math.abs((residual * 10 * 56.11) / 282.47 - s.acidNumber)).toBeLessThan(0.002);
    }
  });
});

describe("estimateBiodiesel", () => {
  it("reproduces the reference card: 57 L of Fast Food WCO", () => {
    const e = estimateBiodiesel(57, categoryReference("fast_food"));
    expect([r2(e.massKg.min), r2(e.massKg.max)]).toEqual([51.55, 60.24]);
    expect([r2(e.productionKg.min), r2(e.productionKg.max)]).toEqual([42.83, 48.42]);
  });

  it("pairs each sample's density with its own yield", () => {
    // 100 kg of feed per sample → the thesis yields in kg: Fried Food 83.6522–84.1260
    const ref = categoryReference("fried_food");
    const perSample = ref.samples.map(s => 100 * s.density * s.yieldPct / 100);
    const e = estimateBiodiesel(100, ref);
    expect(e.productionKg.min).toBeCloseTo(Math.min(...perSample), 10);
    expect(e.productionKg.max).toBeCloseTo(Math.max(...perSample), 10);
  });

  it("treats a negative volume as zero", () => {
    const e = estimateBiodiesel(-5, categoryReference("cafe_restaurant"));
    expect(e.massKg).toEqual({ min: 0, max: 0 });
  });

  it("maps ATLAS types to thesis categories", () => {
    expect(referenceForType("restaurant")?.label).toBe("Café and Restaurant");
    expect(referenceForType("fried_food")?.label).toBe("Fried Food Establishments");
    expect(referenceForType("fast_food")?.label).toBe("Fast Food");
    expect(referenceForType("bakery")).toBeNull();
  });
});
