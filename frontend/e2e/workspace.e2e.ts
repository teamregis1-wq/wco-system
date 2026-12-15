import { test, expect } from "@playwright/test";
import { hasCreds } from "./helpers";

// FT-NAV: the signed-in workspace modules open and show their main content. Read-only.

test.skip(!hasCreds, "E2E_EMAIL / E2E_PASSWORD not set");

const MODULES: { path: string; heading: RegExp }[] = [
  { path: "/dashboard", heading: /dashboard|overview/i },
  { path: "/establishments", heading: /establishments/i },
  { path: "/forecasting", heading: /forecasting/i },
  { path: "/routes", heading: /route/i },
];

for (const m of MODULES) {
  test(`${m.path} opens for a signed-in user`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(m.path);
    await expect(page).toHaveURL(new RegExp(m.path));
    await expect(page.getByRole("heading", { name: m.heading }).first()).toBeVisible();
    expect(errors, "uncaught page errors").toEqual([]);
  });
}
