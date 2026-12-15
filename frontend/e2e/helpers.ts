import { expect, type Page } from "@playwright/test";

export const creds = {
  email: process.env.E2E_EMAIL ?? "",
  password: process.env.E2E_PASSWORD ?? "",
  viewerEmail: process.env.E2E_VIEWER_EMAIL ?? "",
  viewerPassword: process.env.E2E_VIEWER_PASSWORD ?? "",
};
export const hasCreds = Boolean(creds.email && creds.password);
export const hasViewer = Boolean(creds.viewerEmail && creds.viewerPassword);

/** Opens the landing page's sign-in popover and submits the form. */
export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/?signin=1");
  const dialog = page.getByRole("dialog", { name: "Sign in or create an account" });
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder("you@example.com").fill(email);
  await dialog.getByPlaceholder("••••••••").fill(password);
  // The dialog has a "Sign In" tab and a "Sign In" submit button: click the submit button.
  await dialog.locator('form button[type="submit"]').click();
  return dialog;
}
