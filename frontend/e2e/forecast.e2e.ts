import { test, expect } from "@playwright/test";
import { hasCreds } from "./helpers";
import { estimateBiodiesel, categoryReference, type Range } from "../lib/forecast/biodiesel-reference";

// FT-FC / FT-BIO: forecast one establishment, then check the biodiesel estimator end to end.
// Read-only: it requests forecasts but saves nothing.
//
// E2E_ESTABLISHMENT  search text that matches a fried-food establishment with enough history
//                    (default "a": the first match; the scenario check then adapts to its category).

test.skip(!hasCreds, "E2E_EMAIL / E2E_PASSWORD not set");

const F2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const range = (r: Range) => `${F2.format(r.min)}–${F2.format(r.max)}`;

test("city-total forecast shows a chart and no error", async ({ page }) => {
  await page.goto("/forecasting");
  await expect(page.getByRole("radiogroup", { name: "Forecast target" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "City total" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/Up to date · generated/)).toBeVisible({ timeout: 30_000 });
});

test("one establishment: forecast feeds the biodiesel estimator", async ({ page }) => {
  await page.goto("/forecasting");
  await page.getByRole("radio", { name: "One establishment" }).click();
  await page.locator("#fc-search").fill(process.env.E2E_ESTABLISHMENT ?? "a");
  await page.getByRole("listbox", { name: "Matching establishments" }).getByRole("option").first().click();

  const panel = page.locator("section.bd");
  await expect(panel.getByRole("heading", { name: "Biodiesel potential" })).toBeVisible({ timeout: 30_000 });
  for (const label of ["Estimated WCO mass", "Ester content", "Acid number"]) {
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
  }

  // Scenario: type 100 L and compare the shown WCO mass and production with the reference module.
  const subtitle = await panel.locator(".bd-head__sub b").innerText();
  const category = subtitle.startsWith("Fast") ? "fast_food" : subtitle.startsWith("Fried") ? "fried_food" : "cafe_restaurant";
  const expected = estimateBiodiesel(100, categoryReference(category));

  const input = panel.getByLabel("Forecasted WCO generation");
  await input.fill("100");
  await expect(panel.getByText("Scenario", { exact: true })).toBeVisible();
  await expect(panel.locator(".bd-m").filter({ hasText: "Estimated WCO mass" }).locator(".bd-value"))
    .toContainText(range(expected.massKg));
  await expect(panel).toContainText(range(expected.productionKg));

  // Invalid input is rejected with a message.
  await input.fill("-5");
  await expect(panel.getByRole("alert")).toHaveText("Enter a volume of 0 L or more.");
});
