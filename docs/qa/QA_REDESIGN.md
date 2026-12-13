# ATLAS redesign: Phase 8 test report

## How it was tested

- **Automated suites:** backend `pytest` (329 passed, 8 skipped; the skipped tests need a PostgreSQL test database), frontend type-check, lint, `vitest` (23 passed), production build, and the frontend–backend contract test (70 passed).
- **Browser checks:** headless Microsoft Edge driven over the DevTools protocol. Each page was loaded at 1280×720, 1440×900, 1920×1080, 768×1024 and 390×844, with `prefers-reduced-motion: reduce`. For each page the harness recorded:
  - a screenshot
  - horizontal overflow
  - overlapping floating surfaces
  - phone touch targets under 44 px
  - infinite animations
  - console errors and uncaught exceptions
- **Isolated data:** signed-in pages ran against a separate backend on a throwaway SQLite database (demo catalog: 120 establishments, 6,240 synthetic weekly records, one test user per role). The project's real database was not used.

## Results

| Check | Result |
|---|---|
| Landing page and signed-out redirect (`/dashboard` → sign-in), 5 sizes | No overflow, overlaps or console errors; the sign-in popover opens and scrolls into view on phones |
| All 10 modules as admin, 5 sizes (50 page loads) | No console errors, no horizontal overflow, no overlapping surfaces, no infinite animations |
| All 10 modules as researcher, viewer, collector at 1440×900 (30 page loads) | No console errors or overlaps; viewers see no write controls; collectors open Route Optimization on the Collector Finder; non-admins get "Administrators only" on `/admin` and no Administration item in the dock |
| UI values vs API, 3 random establishments (21 checks) | All pass: mean L/week, last record date and number of weeks (Establishments table); mean L/week and Gi* z (Explorer Inspector); first forecast week and 13-week total (Forecasting) |
| Reduced motion | No infinite animations; workspace fades and transitions, popovers and the sign-in card are disabled under `prefers-reduced-motion` |

## Defects found and fixed in this phase

- **Navigation dock (desktop):** icons were squeezed to dots by the hidden labels.
- **Overview panel:** values were clipped. Summary rows now let labels wrap and never clip values.
- **Phone bottom sheets:** sheets ran under the tab bar. They now sit above the tab bar, and the tool dock and summary strip step aside while a sheet is open.
- **Map controls:** they showed on top of full-screen document panels.
- **Split and side panels:** the map was not fitted to the area left visible beside them.
- **Document panel header:** the title collided with the view tabs.
- **Forecast chart:** the y-axis labels wrapped onto two lines.
- **Analytics legend:** the "% of generation" swatch was black.
- **Phone touch targets:** controls, table checkboxes, sort headers, chips, checkbox labels and strip-plot rows were raised to at least 44 px.
- **Landing page:**
  - the count row overflowed sideways
  - barangay labels were drawn under the points
  - the north arrow collided with a graticule label
  - Sign in sat below the fold at 720 px
  - the sign-in popover opened off-screen
- **Legacy screens (dialogs, live navigation, ranked list, location picker, sign-in screens):** emoji or symbol icons, gradients, blur and 16–22 px radii replaced by the icon set and design tokens. The live-navigation buttons are 44 px or larger.

## AI-tells checklist

| Item | Status |
|---|---|
| Gradient hero sections, gradient text, glowing blobs | None (landing gradients removed in Phase 6; remaining gradients are the skeleton shimmer and the resize-handle hatching) |
| Row of identical stat cards with icons in coloured circles | None (Overview uses one editorial strip; Admin uses a one-line summary) |
| Glassmorphism / backdrop blur | Translucent panels added on request in Design Update 1: at least 0.78 opacity behind text, solid with `prefers-reduced-transparency`, without `backdrop-filter` support, and in print |
| One large radius everywhere, big soft shadows | Radii by role (6 / 10 / pill for chips and dock); shadows only on floating surfaces |
| Emoji as icons, sparkles, "AI-powered" badges | None (one icon set, lucide) |
| Marketing filler copy | None found ("seamless", "unlock", "revolutionise", "AI-powered", "cutting-edge") |
| Centred hero + three feature cards | None (landing is a document panel beside a map of real catalog coordinates) |
| Decorative charts with no real data | None (every chart has axes and units, with its source in an (i) note; every mini visual is drawn from API data and has a tooltip with the exact value and provenance) |
| Default font, no hierarchy | Inter Tight and JetBrains Mono (Design Update 1), tabular numerals, the 8-step scale of Design Update 2 (13 px base) |
| Animations on everything | Functional only, 150–200 ms, off under reduced motion |

## Not verified here

- **Real devices and browsers other than Edge:** the checks used headless Edge (Chromium); Safari and Firefox were not tested.
- **Live navigation with real GPS and OSRM on a phone:** not run; the backend tests cover the routing logic.
- **Write flows in the browser:** CSV import, saving routes and retraining were not exercised in the browser, to keep the test database free of writes. The backend test suite covers these endpoints.
- **Map markers:** these stay smaller than 44 px; the map can be zoomed for precise taps.

## Design Update 2 re-test

Same harness and isolated SQLite sandbox as above, after the smaller type
scale, boxed groups and mini visuals were applied to every module.

- **Automated suites:**
  - backend `pytest`: 347 passed, 8 skipped (adds the location-sharing tests)
  - frontend type-check, lint and `vitest` (23 passed)
  - production build
  - contract test: 77 passed (adds the tracking endpoints and the `/design` gallery's reads)

| Check | Result |
|---|---|
| All 10 modules as admin, 5 sizes (50 page loads) | No horizontal overflow, no overlapping surfaces, no infinite animations; console messages are only Recharts development warnings (`defaultProps`) from the library |
| All 10 modules as researcher, viewer, collector at 1440×900 (30 page loads) | No overflow, overlaps or console errors; non-admins still get "Administrators only" on `/admin` |
| UI values vs API, 3 random establishments (21 checks) | All pass. The checker now switches on the hidden Weeks column through the Columns menu's stored choice, opens the Inspector's collapsed "Hot-spot statistics", and compares Gi* z at the 3 decimals shown |
| Mini visuals on `/design` (27) | Every one has an `aria-label`, is keyboard-focusable and shows a tooltip with value and provenance |
| Resize handles | Mouse, touch and keyboard (arrows 16 px, Shift 64 px, Enter or double-click resets), persistence and Reset layout |
| Print | Panels, command bar, dock, chip row and map controls print solid white; PDF print areas and `wco-print-*` classes unchanged |

### Defects found and fixed in this re-test

- **Right-docked panels drifted** when the window became wider. Panel positions are now stored with a "docked right" flag. As a result, the Overview panel no longer covers the summary strip at 1440 px and wider.
- **Phone tab bar:** Update 2's 36 px nav items were under 44 px on phones. They are 44 px again, as are the map-dock buttons and the brand button.
- **(i) buttons and the sheet grab bar:** they keep their look, but an invisible margin makes the hit area 44 px. A tap 18 px off-centre still hits 6 of 7 tested buttons; the seventh shares space with a neighbouring control.
- **Tooltips:** a tooltip closed at once when keyboard focus scrolled its anchor into view; it now follows the anchor.
- **Data Management:** opening `/data?tab=…` landed on Import under React's double-invoked development effects.
- **Inspector:** long addresses were cut from the left instead of the right.
- **Area summary:** the histogram overflowed its box, and tile values were cut off. Units now wrap under the number.
- **Establishment dialogs:** text in `#94a3b8` (2.6:1 on white) replaced with ink-soft `#4F5D55` (6.9:1), and 9–10 px text raised to the 10.5 px label step.

### Still not verified

- **Other browsers:** Safari, Firefox and real phones were not tested, the same as above.
- **Contrast:** checked over the light OpenStreetMap basemap only; no satellite basemap is configured.
- **PDF exports** were not regenerated. Their print areas and print CSS were not changed in Update 2.
- **Strip plot (WCO Generation):** the class labels are SVG text inside 44 px clickable rows. The automated check still counts the text box itself as small.
