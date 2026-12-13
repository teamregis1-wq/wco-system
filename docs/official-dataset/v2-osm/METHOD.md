# v2 synthetic WCO dataset: method

**What it is.** Three years (156 weeks, 11 Dec 2023 – 6 Dec 2026) of weekly waste-cooking-oil (WCO) generation for each of
368 food establishments: the 362 in the reference list *ATLAS – WCO-Generating Food Establishments, Batangas City*
(OpenStreetMap, compiled 9 Dec 2026; copy in `source/`) and 6 establishments added by the researchers (3 fried-food, 3 cafés and restaurants).
**The establishments, names and coordinates are real. Every WCO quantity is
synthetic.** The quantities are built from published per-establishment rates plus a documented calendar model. They are not
measurements and must be described as synthetic in the thesis and on the website.

## 1. Establishments and codes

- Source: the reference PDF's establishment table, extracted unchanged by `extract_list.py` into `establishments_osm.csv`.
- Codes follow the website's scheme, prefix + 3 digits: the PDF's `BC-CR-001` becomes `CR001`, `BC-CS-001` becomes `CS001`,
  `BC-FF-001` becomes `FF001` (same order). The PDF ID is kept in `establishments_osm.csv` (column `pdf_id`) for traceability only.
- Added establishments (`establishments_added.csv`, after the PDF's rows in each class so no existing code or value
  changes), none of them mapped in OpenStreetMap; coordinates supplied by the researchers on 9 Dec 2026, barangay and road
  read from the surrounding map:
  - CS041–CS043, fried-food: OWWO (Calicanto), The Crunch and Kambal Inasal (Alangilan). Tiers chosen by the researchers:
    OWWO and The Crunch A (fried-chicken specialists), Kambal Inasal C (grilled chicken, like Andok's).
  - CR264–CR266, cafés and restaurants: Panatag Cafe - Coffee & Pastries (Alangilan) P, the café tier like the listed
    cafés; Forkies (Balagtas) C, the full-service restaurant tier, since its menu lists chicken wings and fried-chicken
    sandwiches; Always, Amore (Alangilan) P, the café tier (no menu found, so the lower tier was used).
- Website type: CR → `restaurant` (Cafés & Restaurants, 266), CS → `fried_food` (Fried-food establishments, 43),
  FF → `fast_food` (Fast-food chains, 59).
- Coordinates: the PDF's OpenStreetMap points, unchanged; all lie inside the system's study area.
  Barangay: taken from the address where it names one ("Brgy. …"); 55 addresses give only a street or the city, so the barangay is left blank.

## 2. Weekly model

For establishment *i* and week *w* (Monday to Sunday):

    WCO[i,w] = level_i × trend_i(w) × season_i(w) × noise_i(w)

| Component | Definition | Basis |
|---|---|---|
| Prior (tier *b*) | L/week, see "Rate basis" below: A 49.00 · B 42.00 · C, C2 18.93 · E, O, J 11.36 · D 7.57 · P 3.79 · Z 0.26 | Yim et al. (2018); Abrajano et al. (2023); Sadyasmara et al. (2022) |
| level_i | prior × lognormal factor, mean 1, CV 0.30, kept within 0.5–2.0 of the prior and at most 70 L/week | The PDF's own advice to "sample around each prior (lognormal, CV ≈ 0.3–0.5)"; the 70 L/week cap is the highest per-establishment rate measured by Yim et al. (2018), 10 L/day |
| trend_i(w) | exp(−g_i × years before the last week), g_i ~ N(2 %, 1.5 %) per year | **Assumption.** Anchored so the latest week sits at the prior, because the priors are read as the current rate |
| season_i(w) | 1 + s_i × (m_w − 1), where m_w is the mean of the 7 daily calendar multipliers in the week and s_i is the tier's sensitivity × U(0.8, 1.2) | Calendar below; sensitivities are an **assumption** |
| noise_i(w) | lognormal, CV 10 %, AR(1) persistence 0.30 | **Assumption**, the same as the team-approved v1 dataset |

### Rate basis

The reference PDF assigns every establishment to a tier (column `basis`) and gives each tier a rate, most of them from
a 2007 United States student project. Only sources from 2017 onward are used here, so the PDF's tiers are kept and its
rates are replaced. Conversions: 1 US gal = 3.785 L; 1 month = 4.345 weeks.

| Tier | Applied to (PDF) | Count | Prior (L/week) | Source and derivation |
|---|---|---|---|---|
| A | Fried-chicken / fried-pork specialists | 17 | 49.00 | Yim et al. (2018), WCO weighed at food services in Phnom Penh over 14 days: 7–10 L/day; lower bound × 7 days |
| B | Major quick-service chains with fryer menus | 23 | 42.00 | Yim et al. (2018): fast-food outlets generated up to 42 L/week |
| C | Full-service restaurants, roast-and-fried / grilled chicken outlets, hotels with kitchens | 87 | 18.93 | Abrajano et al. (2023), 70 Philippine restaurants: weekly disposal 4–6 gal for 17.1 % (the upper class); midpoint 5 gal |
| C2 | Chinese-style restaurants | 4 | 18.93 | as C (no 2017+ source gives a cuisine-specific rate) |
| E, O, J | Thai / Italian; Middle-Eastern, vegetarian; Japanese / Korean grill | 14 | 11.36 | Abrajano et al. (2023): weekly disposal 1–3 gal for 80 % (the modal class); top of the class, 3 gal, for sit-down restaurants with lighter frying |
| D | Local eateries, carinderias, lomi houses, kiosks, burger stands, donut outlets, bars | 119 | 7.57 | Abrajano et al. (2023): midpoint of the modal class, 2 gal |
| P | Pizza chains, cafés, snack kiosks, bakeshops | 53 | 3.79 | Abrajano et al. (2023): bottom of the modal class, 1 gal |
| Z | Beverage-only shops, lodging, pandesal bakeries | 51 | 0.26 | Sadyasmara et al. (2022), Bali: street vendors used 3 L of oil a month before the pandemic and 38 % became WCO (3 × 0.38 ÷ 4.345) |

Cross-checks: Yim et al. (2018) report other food services at 23–24 L/week, above C and below B. Sadyasmara et al. (2022)
report restaurants and cafés in Bali using 10.2 L of oil a month before the pandemic with 44 % becoming WCO (about
1 L/week), below P, and hotels 127.4 L/month with 39 % becoming WCO (about 11 L/week), close to E/O/J. Abrajano et al.
(2023) measured disposal, not generation, and its daily, weekly and monthly answers are not fully consistent; the weekly
classes are used because the model is weekly. The priors are literature-based starting values for a synthetic dataset and
should be replaced with field data from Batangas City establishments when it is collected.

### Daily calendar multipliers

| Effect | Days | Multiplier | Basis |
|---|---|---|---|
| Christmas season | 1 → 23 Dec (linear ramp) | 1.03 → 1.22 | December is Filipino consumers' peak spending month (Philippine News Agency, 2025); magnitude follows the v1 team decision (weekly 1.05 → 1.20) |
| Christmas to New Year's Eve | 24 – 31 Dec | 1.18 | as above |
| New Year | 1 Jan | 1.10 | **Assumption** |
| January lull | 2 – 20 Jan | 0.92 | **Assumption** (after-holiday spending pullback) |
| Holy Week closures | Maundy Thursday, Good Friday, Black Saturday | 0.50 (week ≈ 0.79) | v1 team decision (Holy Week ×0.80), now applied to the closure days |
| Public holidays | 1 Jan, 9 Apr, 1 May, 12 Jun, 21 Aug, last Mon of Aug, 1 Nov, 30 Nov, 8 Dec, 24/25/30/31 Dec | 1.25 on the day (outside December and Holy Week) | Yim et al. (2018): WCO generation higher on holidays; dates from RA 9492 and RA 10966; magnitude is an **assumption** |
| Sublian Festival / City Foundation Day | run-up 12 – 21 Jul; 22 – 23 Jul | 1.03; 1.25 | Date: Batangas City Government (n.d.); magnitude is an **assumption** |
| Rainy season | 15 Jun – 30 Sep | 0.95 | **Assumption** (southwest monsoon and typhoon weeks reduce foot traffic) |
| Paydays | 15th, 16th, month's last day, 1st | 1.05 | **Assumption, not verified**: no study of Philippine restaurant sales by payday was found |

Tier sensitivity to the calendar: A, B, C2, C, E, O, J = 1.0 (chains and full-service restaurants); D = 0.8 (local eateries);
P = 0.7 (cafés, bakeshops, pizza); Z = 0.4 (beverage shops, lodging, pandesal bakeries). **Assumption.**

Not modelled: Islamic and Chinese New Year holidays and one-off proclamations, specific typhoons or closures,
openings and closures of establishments, missing weeks. Adding any of these would need a dated, verifiable source.

## 3. Files

| File | Contents |
|---|---|
| `source/ATLAS_BatangasCity_WCO_Establishments.pdf` | the reference list as supplied |
| `establishments_osm.csv` | 362 rows: wco_code, pdf_id, name, address, barangay, type, class, latitude, longitude, prior_l_week (the PDF's original rate, kept for traceability, not used), basis, confidence, osm_ref |
| `import/01_establishments.csv` | establishments in the website's import format |
| `establishments_added.csv` | 6 rows added by the researchers (same columns plus `source`) |
| `import/02_wco_records_part1-3.csv` | 57,408 weekly records in the website's import format (notes column marks every row synthetic) |
| `wco_weekly_long.csv` | the same records with ISO week, level, trend, season and noise factors and the calendar effects of each week |
| `VALIDATION.md` | levels vs priors, the yearly pattern, import-rule checks (regenerated with the data) |
| `EVALUATION.md`, `evaluation_<variant>[_s<seed>].json` | the website's LSTM trained offline on this dataset: calendar, volume-only, seasonal and combined variants, three seeds |

Regenerate (from this folder, with `backend\venv\Scripts\python.exe`):

    python -I generate_wco_v2.py     # dataset + VALIDATION.md (deterministic, seed 20261209)
    python -I evaluate_v2.py combined [seed]     # default model (seasonal adjustment + window normalisation); needs PyTorch
    python -I evaluate_v2.py volume_only [seed]  # also: seasonal, calendar; seeds 42 (default), 7, 2026
    python -I evaluate_v2.py report              # rewrite EVALUATION.md from the saved results

## 4. References

Abrajano, R. M. C., Gaspar, L. A. G., Fabro, G. S. R., Ramos, J. N., & Rabago, R. M. A. (2023). Waste cooking oil disposal
practices of selected restaurants in Subic Bay, Olongapo and Zambales. *International Journal of Multidisciplinary: Applied
Business and Education Research, 4*(4), 1173–1181. https://doi.org/10.11594/ijmaber.04.04.15

Batangas City Government. (n.d.). *Historical background*. Batangas City Official Website.
https://www.batangascity.gov.ph/web/about-the-city/city-profile/historical-background

OpenStreetMap contributors. (2026). *OpenStreetMap data, Batangas City, Batangas (relation 6185647)* [Data set; extracted
9 December 2026 via the Overpass API]. ODbL 1.0. https://www.openstreetmap.org/relation/6185647

Philippine News Agency. (2025, December 19). December is PH consumer's peak spending month. *SunStar*.
https://www.sunstar.com.ph/cebu/december-is-ph-consumers-peak-spending-month

Sadyasmara, C. A. B., Satriawan, I. K., Yuarini, D. A. A., Wahyuni, D., & Putra, I. G. A. M. (2022). Potential analysis and
distribution flow of waste cooking oil in Bali Province. *International Journal of Current Microbiology and Applied Sciences,
11*(9), 120–130.
https://doi.org/10.20546/ijcmas.2022.1109.014

Yim, M., Spoann, V., & Fujiwara, T. (2018). *A study of waste cooking oil management of food services in Phnom Penh, Cambodia*.
https://www.eco-web.com/edi/04533.html

Republic Act No. 9492 (2007), on the rationalization of the celebration of national holidays; Republic Act No. 10966 (2017),
declaring 8 December (Feast of the Immaculate Conception) a special non-working holiday.
