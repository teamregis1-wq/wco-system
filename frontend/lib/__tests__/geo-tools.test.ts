import { describe, expect, it } from "vitest";
import { formatMeters, nearest, pathLengths, pointInPolygon, rectToPolygon } from "../map/geo-tools";
import { destinationPoint } from "../routing/nav-geo";

const O = { lat: 13.75, lng: 121.05 };

describe("geo tools", () => {
  it("tests points against a polygon (incl. concave)", () => {
    const square = rectToPolygon({ lat: 13.74, lng: 121.04 }, { lat: 13.76, lng: 121.06 });
    expect(pointInPolygon(O, square)).toBe(true);
    expect(pointInPolygon({ lat: 13.77, lng: 121.05 }, square)).toBe(false);
    // An L shape: the notch (top-right quarter) is outside.
    const L = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 1, lng: 2 }, { lat: 1, lng: 1 }, { lat: 2, lng: 1 }, { lat: 2, lng: 0 }];
    expect(pointInPolygon({ lat: 0.5, lng: 0.5 }, L)).toBe(true);
    expect(pointInPolygon({ lat: 1.5, lng: 1.5 }, L)).toBe(false);
    expect(pointInPolygon(O, [O, O])).toBe(false);
  });

  it("measures segments and total geodesically", () => {
    const a = destinationPoint(O, 0, 300), b = destinationPoint(a, 90, 400);
    const { segments, total } = pathLengths([O, a, b]);
    expect(segments[0]).toBeCloseTo(300, 3);
    expect(segments[1]).toBeCloseTo(400, 3);
    expect(total).toBeCloseTo(700, 3);
    expect(pathLengths([O]).total).toBe(0);
  });

  it("finds the nearest items by straight-line distance", () => {
    const items = [500, 100, 300].map(m => ({ m, at: destinationPoint(O, 45, m) }));
    const r = nearest(O, items, i => i.at, 2);
    expect(r.map(x => x.item.m)).toEqual([100, 300]);
    expect(r[0].meters).toBeCloseTo(100, 3);
  });

  it("formats measured distances", () => {
    expect(formatMeters(842.4)).toBe("842 m");
    expect(formatMeters(1240)).toBe("1.24 km");
    expect(formatMeters(15_400)).toBe("15.4 km");
  });
});
