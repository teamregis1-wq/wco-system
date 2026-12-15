import { test as setup, expect } from "@playwright/test";
import fs from "node:fs";
import { creds, hasCreds, signIn } from "./helpers";

const AUTH_FILE = "e2e/.auth/user.json";

setup("sign in once and save the session", async ({ page }) => {
  fs.mkdirSync("e2e/.auth", { recursive: true });
  if (!hasCreds) {
    // Leave an empty session so the signed-in project can load; its tests skip themselves.
    fs.writeFileSync(AUTH_FILE, JSON.stringify({ cookies: [], origins: [] }));
    setup.skip(true, "E2E_EMAIL / E2E_PASSWORD not set");
  }
  await signIn(page, creds.email, creds.password);
  await expect(page).toHaveURL(/\/map/);
  await page.context().storageState({ path: AUTH_FILE });
});
