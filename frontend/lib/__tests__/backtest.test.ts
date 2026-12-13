import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveBacktest } from "../forecast/backtest";

// The stored evaluation of the trained model (backend model artifact), not sample data.
const META = join(__dirname, "../../../backend/app/services/model_artifacts/versions/lstm-20261128T030807Z-j5/metadata.json");

describe("13-week backtest summary", () => {
  const meta = JSON.parse(readFileSync(META, "utf8"));
  const ms = meta.metrics.multi_step;

  it("uses weeks 1–13 and pools them (equal forecasts per step)", () => {
    const { steps, summary } = deriveBacktest(ms);
    expect(steps.map(s => s.h)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(summary).not.toBeNull();
    expect(summary!.n).toBe(479);
    expect(summary!.mae.toFixed(3)).toBe("2.759");
    expect(summary!.rmse.toFixed(3)).toBe("3.584");
    expect(summary!.naive!.toFixed(3)).toBe("9.874");
  });

  it("matches the pooled figures stored with the model", () => {
    const { summary } = deriveBacktest(ms);
    expect(summary!.mae).toBeCloseTo(ms.model.mae, 3);
    expect(summary!.rmse).toBeCloseTo(ms.model.rmse, 3);
    expect(summary!.naive!).toBeCloseTo(ms.naive_last_week.mae, 3);
  });

  it("does not pool without the forecast count or with missing steps", () => {
    expect(deriveBacktest({ ...ms, forecasts: undefined }).summary).toBeNull();
    expect(deriveBacktest({ ...ms, per_horizon: ms.per_horizon.slice(0, 12) }).summary).toBeNull();
  });
});
