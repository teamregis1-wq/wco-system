import { describe, expect, it } from "vitest";
import {
  bannerText, bearingDeg, currentStepIndex, destinationPoint, formatDistance, haversineM,
  instructionText, maneuverIcon, pointAtDistance, prepareLine, remainingSeconds, snapToLine,
  splitAt, stepStarts, type NavStep,
} from "../routing/nav-geo";

// A 2 km straight road due north from (13.75, 121.05), a vertex every 500 m.
const START = { lat: 13.75, lng: 121.05 };
const north = (m: number) => destinationPoint(START, 0, m);
const ROAD: [number, number][] = [0, 500, 1000, 1500, 2000].map(m => [north(m).lat, north(m).lng]);
const line = prepareLine(ROAD);

function step(p: Partial<NavStep>): NavStep {
  return { type: "turn", modifier: null, name: "", ref: null, distance_m: 0, duration_s: 0,
           bearing_after: null, exit: null, ...p };
}

describe("geometry", () => {
  it("measures distance and bearing", () => {
    expect(haversineM({ lat: 13, lng: 121 }, { lat: 14, lng: 121 })).toBeCloseTo(111_195, -1);
    expect(bearingDeg({ lat: 13.75, lng: 121.05 }, { lat: 13.76, lng: 121.05 })).toBeCloseTo(0, 3);
    expect(bearingDeg({ lat: 13.75, lng: 121.05 }, { lat: 13.75, lng: 121.06 })).toBeCloseTo(90, 1);
  });

  it("moves a point along a bearing", () => {
    const p = destinationPoint({ lat: 13.75, lng: 121.05 }, 90, 80);
    expect(haversineM({ lat: 13.75, lng: 121.05 }, p)).toBeCloseTo(80, 3);
    expect(p.lng).toBeGreaterThan(121.05);
  });

  it("prepares cumulative distances", () => {
    expect(line.total).toBeCloseTo(2000, 3);
    expect(line.cum[2]).toBeCloseTo(1000, 3);
  });

  it("snaps a point beside the road onto it", () => {
    const beside = destinationPoint(north(750), 90, 30);   // 750 m along, 30 m east
    const s = snapToLine(line, beside);
    expect(s.offsetM).toBeCloseTo(30, 0);
    expect(s.alongM).toBeCloseTo(750, -1);
    expect(s.segIndex).toBe(1);
  });

  it("clamps snapping before the start and after the end", () => {
    expect(snapToLine(line, { lat: 13.74, lng: 121.05 }).alongM).toBe(0);
    expect(snapToLine(line, { lat: 13.80, lng: 121.05 }).alongM).toBeCloseTo(line.total, 6);
  });

  it("finds the point at a distance and splits the line there", () => {
    const at = pointAtDistance(line, 1250);
    expect(haversineM(at.point, north(1250))).toBeLessThan(0.5);
    expect(at.bearing).toBeCloseTo(0, 3);
    const s = snapToLine(line, at.point);
    const { traveled, remaining } = splitAt(line, s);
    expect(traveled[traveled.length - 1]).toEqual(remaining[0]);
    expect(traveled.length + remaining.length).toBe(ROAD.length + 2);
  });
});

describe("steps and ETA", () => {
  const steps = [
    step({ type: "depart", name: "Rizal Avenue", distance_m: 800, duration_s: 80, bearing_after: 0 }),
    step({ type: "turn", modifier: "left", name: "P. Burgos St.", distance_m: 1200, duration_s: 240 }),
    step({ type: "arrive", distance_m: 0, duration_s: 0 }),
  ];
  const starts = stepStarts(steps);

  it("locates the current step", () => {
    expect(starts).toEqual([0, 800, 2000]);
    expect(currentStepIndex(starts, 0)).toBe(0);
    expect(currentStepIndex(starts, 799)).toBe(0);
    expect(currentStepIndex(starts, 800)).toBe(1);
    expect(currentStepIndex(starts, 2000)).toBe(2);
  });

  it("computes remaining time from step durations", () => {
    expect(remainingSeconds(steps, starts, 0)).toBeCloseTo(320);
    expect(remainingSeconds(steps, starts, 400)).toBeCloseTo(40 + 240);   // half of step 1 left
    expect(remainingSeconds(steps, starts, 1400)).toBeCloseTo(120);       // half of step 2 left
    expect(remainingSeconds([], [], 500, { totalM: 2000, totalS: 400 })).toBeCloseTo(300);
  });

  it("writes Google-Maps-style instructions", () => {
    expect(bannerText(steps[1], 200)).toBe("In 200 m, turn left onto P. Burgos St.");
    expect(bannerText(step({ modifier: "right", name: "Rizal Avenue" }), 450)).toBe("In 450 m, turn right onto Rizal Avenue.");
    expect(instructionText(steps[0])).toBe("Head north on Rizal Avenue");
    expect(instructionText(steps[2], "Cafe Lucia")).toBe("Arrive at Cafe Lucia");
    expect(instructionText(step({ type: "roundabout", exit: 2, name: "Diversion Road" })))
      .toBe("At the roundabout, take the 2nd exit onto Diversion Road");
    expect(instructionText(step({ type: "turn", modifier: "uturn" }))).toBe("Make a U-turn");
    expect(instructionText(step({ type: "new name", name: "National Highway", ref: "AH26" })))
      .toBe("Continue onto National Highway (AH26)");
    expect(bannerText(steps[1], 8)).toBe("Turn left onto P. Burgos St.");
  });

  it("formats distances like a navigator", () => {
    expect(formatDistance(43)).toBe("40 m");
    expect(formatDistance(212)).toBe("200 m");
    expect(formatDistance(1240)).toBe("1.2 km");
    expect(formatDistance(15_400)).toBe("15 km");
  });

  it("chooses maneuver icons", () => {
    expect(maneuverIcon(steps[1])).toEqual({ kind: "arrow", rotate: -90 });
    expect(maneuverIcon(step({ modifier: "slight right" }))).toEqual({ kind: "arrow", rotate: 40 });
    expect(maneuverIcon(steps[2])).toEqual({ kind: "arrive" });
    expect(maneuverIcon(step({ type: "roundabout" }))).toEqual({ kind: "roundabout" });
  });
});
