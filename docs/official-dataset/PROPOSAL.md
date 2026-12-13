# Official synthetic WCO dataset: proposal and team decisions

Status: **parameters approved 2026-12-06 (see §6); dataset generated and loaded into the project database on 2026-12-06 after team approval** (356 establishments, 55,536 synthetic weekly records; the 120 demo rows retired as `DEMO-…`, inactive). See REHEARSAL.md for the checks.

All weekly volumes in the dataset will be **synthetic** and labelled `data_source=synthetic`. Establishment names, addresses and categories come from ESTABS.pdf. Volume levels come only from the published studies below; every value without a published source is marked **ASSUMPTION**.

## 1. Sources read in full

| # | Study | Where / who | What it measured |
|---|---|---|---|
| S1 | Abrajano, Gaspar, Fabro, Ramos & Rabago (2023). *Waste Cooking Oil Disposal Practices of Selected Restaurants in Subic Bay, Olongapo and Zambales.* IJMABER 4(4), 1173–1181. doi:10.11594/ijmaber.04.04.15 | Philippines, restaurants, n = 70 in the tables (the text says 78) | Self-reported WCO disposal volume, daily / weekly / monthly bands (Table 3). No breakdown by restaurant type. |
| S2 | Yim, Spoann & Fujiwara (Dec 2018). *A Study of Waste Cooking Oil Management of Food Services in Phnom Penh, Cambodia.* | Cambodia, 16 food services; WCO measured at 4 fast-food restaurants, 2 company food services (C.P. Cambodia) and 2 street vendors for 2 weeks | WCO litres per day by type (Table 4) plus text figures |

Studies found but not usable: Namoco & Comaling (Cagayan de Oro) give only a combined total of 2,521.716 L/week, with no establishment count and no full text obtainable. The Gualaceo, Ecuador study gives canton totals only.

### What S1 says (Table 3, n = 70; gallons taken as US gallons, 3.785 L; the paper does not say)

| Basis | Band | Share | Same band in L/week |
|---|---|---|---|
| Weekly | 1–3 gal | 80.0 % | **3.8–11.4** |
| Weekly | 4–6 gal | 17.1 % | **15.1–22.7** |
| Weekly | others | 2.9 % | not stated |
| Daily | below 3 L | 60.0 % | below 21 (7-day week) |
| Daily | 3 L / 4 L | 27.1 % / 7.1 % | 21 / 28 |
| Monthly | below 5 gal | 54.3 % | below 4.4 |
| Monthly | 5–10 gal | 41.4 % | 4.4–8.7 |

The three rows do not agree with one another: the daily row implies about twice the weekly row, and the monthly row about half. **Proposal: use the weekly row**, because the dataset is weekly and that row needs no unit conversion across periods.

### What S2 says (fast food; the paper contradicts itself)

| Place in paper | Fast food | Company food service | Street vendor |
|---|---|---|---|
| Table 4 (L/day per site) | 8.4 → 58.8 L/week | 7.5 → 52.5 L/week | 10.0 → 70 L/week |
| Section 3.4 (L/day) | 3.4 → 23.8 L/week | 3.7 → 25.9 L/week | 1.15 → 8.1 L/week |
| Section 3.8 | "up to 42 l/week" | "23–24 l/week" (all others) | — |

## 2. Proposed weekly volume per establishment (mean level)

Each establishment gets one fixed mean weekly volume, drawn once with a fixed random seed. Its weekly values then vary around that mean (Section 3).

| Sub-type (from the list's Detailed Type) | Rows | Proposed mean level, L/week | Basis |
|---|---|---|---|
| Restaurant, full-service or mixed café-restaurant (CR) | 172 + 21 + 1 unspecified | 80 % drawn from 3.8–11.4; 20 % drawn from 15.1–22.7 | S1 weekly row. The 2.9 % "others" are folded into the upper band (**ASSUMPTION**). |
| Café / coffee shop / milk tea / bakery-café (CR) | 123 | 3.8–11.4 (the S1 lower band only) | S1 has no café breakdown. Leaving cafés out of the upper band is an **ASSUMPTION** (less frying). The alternative is to treat cafés like restaurants. |
| Fast food (FF) | 47 | 23.8–42.0 | S2 text: Section 3.4 (3.4 L/day) to Section 3.8 ("up to 42 l/week"). S2 Table 4 (58.8) is not used, because it conflicts with the text. |
| Quick-service listed under CR | 5 | restaurant band if the official category is kept; fast-food band if reclassified | see decision 4 |
| Fried food (CS) | 3 | see decision 3 | S2 street-vendor figures differ about 9× (8.1 vs 70 L/week), so they cannot be defended. |

Draws within a band are uniform. That is an **ASSUMPTION**: the sources give bands, not distributions.

## 3. Week-to-week behaviour (no source covers this)

None of the sources reports how one establishment's volume changes from week to week, by season, or over years. Whatever is chosen here is an **ASSUMPTION** and will be labelled in the dataset notes.

- Week-to-week variation: multiplicative noise with a 10 % coefficient of variation (**ASSUMPTION**).
- Long-term trend: none (**ASSUMPTION**).
- Seasonality: see decision 6.
- Every establishment gets 156 complete consecutive Monday weeks ending with the last completed week. Values are rounded to 0.01 L and are never negative. This meets the training rules: runs of at least 13 weeks, no duplicates, within 0–10,000 L.

## 4. Coordinates

OpenStreetMap lookup at 1 request per second. Every row records its method and confidence: plus code / building / place name / street / barangay centre / none. The results are in `geocode_results.csv`. Rows placed only at a barangay centre are low-confidence, and several will share one point.

## 5. Decisions needed from the team

1. **Volume bands (Section 2):** approve, or adjust. In particular, should cafés use the lower band only (proposed) or the full restaurant distribution?
2. **Same-site pairs:** 19 pairs are listed in `roster_review.md` §A. Proposed: merge only the clear double entries: Tabemono, Inhinyero Tea House, Buttered Toast and Coffee, Pronto Café and Solana Heirloom. Keep the rest, such as Barakade café vs Barakade Resto Bar, which may be two outlets in one building.
3. **Fried Food rows** (OWWO, INASAL, THE CRUNCH) have no address. Either the team supplies addresses, or they are excluded. If included, which volume band? Proposed: the fast-food band (**ASSUMPTION**).
4. **Category mismatches:** Burger King, McInfinity (Calicanto), WOW Brand, Batangas Bay Citifood and Boomtown are listed as "Restaurant and Cafes" but their detailed type says fast-food or quick-service. Proposed: keep the official category.
5. **Outside the city:** Jovan Café and Love Café give San Pascual addresses, and Taiwan Milktea gives Taysan. Keep or exclude?
6. **Seasonality:** (a) none, which is the most defensible; or (b) a December peak and Holy Week dip, with magnitudes the team chooses, labelled as assumptions.
7. **Code collision:** the 120 demo establishments already use FF001–FF040. Proposed: when the demo rows are deactivated, rename their codes to `DEMO-FF001` and so on. This is reversible, and weekly records link by ID rather than code. The official list then keeps FF001–FF047, CR001–CR322 and CS001–CS003. Codes are reassigned after decision 2.

## 6. Team decisions (2026-12-06) and how they were applied

| # | Decision | Applied in |
|---|---|---|
| 1 | The bands are approved. Café and restaurant stay one class (CR). Cafés default to the lower band unless their listing shows food service. Beverage-only cafés are excluded. | `finalize_roster.py`: food-serving rows use the restaurant mix, café-only rows the lower band. The 8 rows whose name or detailed type marks them as tea, milk-tea or milkshake shops, with no food service listed, are excluded (`excluded_rows.csv`). Plain "COFFEE SHOP" rows stay, because the list does not show whether they fry. The team can exclude more in `overrides.csv`. |
| 2 | Merge Tabemono, Inhinyero, Buttered Toast, Pronto and Solana Heirloom if the addresses match | All five addresses name the same street or building. Merged, keeping the first row; detailed types combined. |
| 3 | Keep OWWO, INASAL and THE CRUNCH; the team pins them by hand | Kept as CS001–CS003. Coordinates are read from `overrides.csv`. |
| 4 | Keep the official category and add a research classification; fast-food chains count as fast food | `establishment_type` keeps the list's category. `research_type` and `research_reason` record the reclassification of 16 rows to fast food, for example Burger King, Chowking, Mang Inasal, Pizza Hut and McInfinity. |
| 5 | Exclude Jovan Café, Love Café and Taiwan Milktea | `excluded_rows.csv` |
| 6 | Apply seasonality | `generate_wco.py`: a Christmas-season ramp (×1.05 up to ×1.20) and Holy Week ×0.80. These magnitudes are **ASSUMPTIONS**; change them in one block. |
| 7 | Rename the demo codes and keep FF/CR/CS for the official list | `retire_demo_establishments.py` renames them to `DEMO-…` and deactivates them. It is reversible and tested on a copy of the sandbox. It has not been run on the real database. |

Note: the café-and-restaurant prefix is **CR**, as the team confirmed on 2026-12-06. It replaces the CF used in the first drafts.
