# End-to-end tests (Playwright)

Browser tests for the main ATLAS flows. They complement the unit tests (`npm test`, Vitest) and the
backend tests (`pytest`). Each test names the functional test case it covers (FT-AUTH, FT-NAV, FT-FC,
FT-BIO, FT-RBAC) from the validation plan.

| File | Needs an account | What it checks |
| --- | --- | --- |
| `public.e2e.ts` | no | Landing page and sign-in box; signed-out visitors are sent to sign-in from protected pages; a wrong password shows an error |
| `workspace.e2e.ts` | yes | Dashboard, Establishments, Forecasting and Routes open without page errors |
| `forecast.e2e.ts` | yes | City-total forecast loads; one establishment's forecast feeds the biodiesel estimator; a 100 L scenario shows the same WCO mass and production as `lib/forecast/biodiesel-reference.ts`; a negative volume is rejected |
| `roles.e2e.ts` | viewer account | A viewer sees "Access restricted" on Administration |

The tests only read. They request forecasts but never create, edit or delete records, so they are safe
to run against the deployed site.

## Run

```bash
cd frontend
npx playwright install chromium          # once; or set E2E_CHANNEL=msedge to use the installed Edge

# against a local dev server (npm run dev, with the backend running)
npm run test:e2e

# against the deployed site, signed in
E2E_BASE_URL=https://wco-system-six.vercel.app \
E2E_EMAIL=<admin or researcher email> E2E_PASSWORD=<password> \
E2E_VIEWER_EMAIL=<viewer email> E2E_VIEWER_PASSWORD=<password> \
npm run test:e2e
```

PowerShell: set each variable first, e.g. `$env:E2E_BASE_URL = "https://wco-system-six.vercel.app"`.

Optional: `E2E_ESTABLISHMENT` = search text for the establishment used in the forecast test (default `a`,
the first match). Without `E2E_EMAIL`/`E2E_PASSWORD` the signed-in tests are skipped, not failed.

Never commit credentials. The saved session (`e2e/.auth/`), `test-results/` and `playwright-report/` are
git-ignored. Open the last HTML report with `npx playwright show-report`.
