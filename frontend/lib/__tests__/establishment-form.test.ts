import { describe, expect, it } from "vitest";
import { checkCode, checkCoords, codeScheme, nearbyDuplicates, nextFreeCode, parseApiError, similarNames } from "../establishments/establishment-form";

const rows = [
  { wco_code: "FF001", type: "fast_food" }, { wco_code: "FF002", type: "fast_food" }, { wco_code: "FF040", type: "fast_food" },
  { wco_code: "RS001", type: "restaurant" }, { wco_code: "FM019", type: "fried_food" }, { wco_code: "FM020", type: "fried_food" },
];

describe("WCO codes", () => {
  it("derives the prefix and width from the existing codes of the type", () => {
    expect(codeScheme("fried_food", rows)).toEqual({ prefix: "FM", width: 3 });
    expect(codeScheme("fast_food", rows)).toEqual({ prefix: "FF", width: 3 });
  });
  it("suggests the next free code after the highest number", () => {
    expect(nextFreeCode("fast_food", rows)).toBe("FF041");
    expect(nextFreeCode("fried_food", rows)).toBe("FM021");
    expect(nextFreeCode("restaurant", rows)).toBe("RS002");
  });
  it("falls back to a type prefix when a type has no codes yet", () => {
    expect(nextFreeCode("fast_food", [])).toBe("FF001");
  });
  it("checks the format and uniqueness (case-insensitive)", () => {
    expect(checkCode("FF041", rows)).toBeNull();
    expect(checkCode("ff001", rows)).toMatch(/already in use/);
    expect(checkCode("FF-41", rows)).toMatch(/letters followed by digits/);
    expect(checkCode("", rows)).toMatch(/Enter/);
  });
});

describe("coordinates", () => {
  it("requires numbers inside the server's study area", () => {
    expect(checkCoords("13.7565", "121.0583")).toEqual({});
    expect(checkCoords("", "121")).toHaveProperty("latitude");
    expect(checkCoords("121.05", "13.75").latitude).toMatch(/between −90 and 90/);
    expect(checkCoords("15.0", "121.0").latitude).toMatch(/study area/);
  });
});

describe("possible duplicates", () => {
  const near = [{ id: 1, name: "Jollibee Batangas City", latitude: 13.7565, longitude: 121.0583, wco_code: "FF001" }];
  it("matches similar names", () => {
    expect(similarNames("Jollibee", "Jollibee Batangas City")).toBe(true);
    expect(similarNames("Mang Inasal", "Jollibee")).toBe(false);
  });
  it("only within 20 m and not the record itself", () => {
    expect(nearbyDuplicates("jollibee", 13.7566, 121.0583, near)).toHaveLength(1);       // ~11 m
    expect(nearbyDuplicates("jollibee", 13.7570, 121.0583, near)).toHaveLength(0);       // ~56 m
    expect(nearbyDuplicates("jollibee", 13.7566, 121.0583, near, 1)).toHaveLength(0);
  });
});

describe("server errors", () => {
  it("maps a duplicate code (409) to the code field", () => {
    expect(parseApiError(409, { detail: "WCO code FF001 is already in use." }).fields).toEqual({ wco_code: "WCO code FF001 is already in use." });
  });
  it("maps validation errors to their fields, and study-area errors to the coordinates", () => {
    const r = parseApiError(422, { detail: [
      { loc: ["body", "name"], msg: "String should have at least 1 character" },
      { loc: ["body"], msg: "Value error, Coordinates are outside the study area" },
    ] });
    expect(r.fields.name).toMatch(/at least 1/);
    expect(r.fields.latitude).toMatch(/study area/);
  });
});
