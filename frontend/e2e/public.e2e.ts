import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

// FT-AUTH: what a signed-out visitor can and cannot do. Read-only apart from one failed sign-in.

test("landing page loads and offers sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/ATLAS/i);
  const btn = page.getByRole("button", { name: "Sign in", exact: true }).first();
  await expect(btn).toBeVisible();
  await btn.click();
  const dialog = page.getByRole("dialog", { name: "Sign in or create an account" });
  await expect(dialog.getByPlaceholder("you@example.com")).toBeVisible();
  await expect(dialog.getByPlaceholder("••••••••")).toBeVisible();
});

for (const path of ["/dashboard", "/forecasting", "/routes", "/admin"]) {
  test(`signed-out visitor is sent to sign-in from ${path}`, async ({ page }) => {
    await page.goto(path);
    // ProtectedRoute redirects to /?signin=1; the landing page opens the box and tidies the URL back to /.
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(\?[^#]*)?(#.*)?$/);
    await expect(page.getByRole("dialog", { name: "Sign in or create an account" })).toBeVisible();
  });
}

test("wrong credentials show an error and do not sign in", async ({ page }) => {
  const dialog = await signIn(page, "e2e-no-such-user@example.com", "definitely-wrong-password");
  await expect(dialog.getByText(/invalid|incorrect|failed|wrong|not found/i)).toBeVisible();
  await expect(page).not.toHaveURL(/\/map/);
});
