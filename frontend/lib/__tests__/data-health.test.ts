import { describe, expect, it } from "vitest";
import { checkHealth, normaliseName, type HealthEstablishment } from "../establishments/data-health";
import { destinationPoint } from "../routing/nav-geo";

const O = { lat: 13.75, lng: 121.05 };
const est = (id: number, over: Partial<HealthEstablishment> = {}): HealthEstablishment => ({
  id, name: `Place ${id}`, wco_code: `C${id}`, latitude: O.lat, longitude: O.lng + id * 0.001,
  address: "Somewhere", is_active: true, ...over,
});

describe("data health", () => {
  it("normalises names for duplicate matching", () => {
    expect(normaliseName("Jollibee – P. Burgos")).toBe("jollibee p burgos");
    expect(normaliseName("Café  Lucía")).toBe("cafe lucia");
  });

  it("flags no records, missing address and out-of-area coordinates", () => {
    const { issues } = checkHealth(
      [est(1), est(2, { address: " " }), est(3, { latitude: 14.5 }), est(4, { is_active: false })],
      new Set([2, 3]), {},
    );
    const kinds = (id: number) => issues.filter(i => i.id === id).map(i => i.kind).sort();
    expect(kinds(1)).toEqual(["no_records"]);
    expect(kinds(2)).toEqual(["no_address"]);
    expect(kinds(3)).toEqual(["out_of_area"]);
    expect(kinds(4)).toEqual([]);              // inactive: not expected to report
  });

  it("finds same-name establishments within 20 m only", () => {
    const near = destinationPoint(O, 90, 12), far = destinationPoint(O, 90, 35);
    const { issues } = checkHealth([
      est(1, { name: "Kainan ni Aling Rosa", latitude: O.lat, longitude: O.lng }),
      est(2, { name: "KAINAN NI ALING ROSA", latitude: near.lat, longitude: near.lng }),
      est(3, { name: "Kainan ni Aling Rosa", latitude: far.lat, longitude: far.lng }),
    ], new Set([1, 2, 3]), {});
    const dup = issues.filter(i => i.kind === "duplicate");
    expect(dup.map(i => [i.id, i.otherId])).toEqual([[1, 2], [2, 1]]);
  });

  it("measures staleness against the newest record in the data", () => {
    const { issues, newest } = checkHealth([est(1), est(2), est(3)], new Set([1, 2, 3]),
      { "1": "2026-11-09", "2": "2026-10-26", "3": "2026-10-19" });
    expect(newest).toBe("2026-11-09");
    expect(issues.filter(i => i.kind === "stale").map(i => i.id)).toEqual([3]);   // 21 days; 14 is not stale
  });
});
