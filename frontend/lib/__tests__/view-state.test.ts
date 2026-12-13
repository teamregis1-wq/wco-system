import { describe, expect, it } from "vitest";
import { parseViewState, serializeViewState, type ViewState } from "../map/view-state";

describe("view state in the URL", () => {
  it("round-trips every field", () => {
    const s: ViewState = {
      view: { lat: 13.756512, lng: 121.058333, zoom: 15 },
      layers: ["establishments", "heat"], selected: 42, color: "gi", hiddenClasses: ["fast_food"],
      area: [{ lat: 13.74, lng: 121.04 }, { lat: 13.74, lng: 121.06 }, { lat: 13.76, lng: 121.06 }], areaFilter: true,
      compare: [3, 9], pin: { lat: 13.75, lng: 121.05 },
    };
    const q = serializeViewState(s);
    expect(q).toContain("v=13.75651,121.05833,15");
    expect(q).toContain("area=13.74,121.04;13.74,121.06;13.76,121.06");
    const back = parseViewState(`?${q}`);
    expect(back).toEqual({ ...s, view: { lat: 13.75651, lng: 121.05833, zoom: 15 } });
  });

  it("omits defaults and ignores invalid values", () => {
    expect(serializeViewState({ color: "class", compare: [], hiddenClasses: [] })).toBe("");
    const p = parseViewState("v=200,121,15&sel=abc&col=pink&area=1,2;3,4&cmp=1,x,-3,2,5,6,7&pin=13,999");
    expect(p.view).toBeUndefined();
    expect(p.selected).toBeNull();
    expect(p.color).toBeUndefined();
    expect(p.area).toBeNull();                 // fewer than 3 vertices
    expect(p.compare).toEqual([1, 2, 5, 6]);   // valid ids, at most 4
    expect(p.pin).toBeNull();
  });

  it("keeps an explicitly empty layer list (all layers off)", () => {
    expect(parseViewState("ly=").layers).toEqual([]);
    // Links saved before the "ly" rename no longer control the layers.
    expect(parseViewState("l=establishments,live").layers).toBeUndefined();
  });
});
