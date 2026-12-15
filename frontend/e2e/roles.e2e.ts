import { test, expect } from "@playwright/test";
import { creds, hasViewer, signIn } from "./helpers";

// FT-RBAC: a viewer cannot open Administration. Uses its own fresh session, not the saved one.

test.use({ storageState: { cookies: [], origins: [] } });
test.skip(!hasViewer, "E2E_VIEWER_EMAIL / E2E_VIEWER_PASSWORD not set");

test("viewer sees 'Access restricted' on /admin", async ({ page }) => {
  await signIn(page, creds.viewerEmail, creds.viewerPassword);
  await expect(page).toHaveURL(/\/map/);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Access restricted" })).toBeVisible();
});
