import { describe, expect, it } from "vitest";
import { parseCSV } from "../establishments/csv";
import { validateCityWco } from "../establishments/import-export";

const ests = [
  { id: 1, wco_code: "RS001", is_active: true },
  { id: 2, wco_code: "FF002", is_active: true },
  { id: 3, wco_code: "FR003", is_active: false },
];

describe("city-wide WCO import validation", () => {
  it("maps codes to establishments and reuses the per-establishment rules", () => {
    const csv = [
      "WCO Code,week_date,quantity_liters",
      "RS001,2026-11-02,12.5",
      "rs001,2026-11-02,13",          // duplicate week for the same establishment
      "FF002,2026-11-02,8",           // same week, other establishment: fine
      "FF002,2026-11-04,8",           // Wednesday
      "FR003,2026-11-02,4",           // inactive
      "XX999,2026-11-02,4",           // unknown
      ",2026-11-02,4",                // no code
    ].join("\n");
    const r = validateCityWco(parseCSV(csv), ests);
    expect(r.valid.map(v => [v.establishment_id, v.week_date, v.quantity_liters])).toEqual([[1, "2026-11-02", 12.5], [2, "2026-11-02", 8]]);
    expect(r.establishments).toBe(2);
    expect(r.errors.map(e => e.line)).toEqual([3, 5, 6, 7, 8]);
    expect(r.errors.find(e => e.line === 6)?.message).toMatch(/inactive/);
    expect(r.errors.find(e => e.line === 5)?.message).toMatch(/Monday/);
  });
});
