---
version: 1
slug: "frontend-app-page-tsx"
primary_target: "frontend/app/page.tsx"
related_targets: ["frontend/components/landing"]
---

# Surface brief: public landing (WCO Atlas)

Scope: `/` (frontend/app/page.tsx and components/landing*). Visitor mode: **Persuade**.
Audience: the thesis adviser and panel first, then future city staff and collectors. Job: understand what ATLAS
does for Batangas City WCO collection, trust that it is honest about its data, and sign in / open the workspace.
Action: "Explore ATLAS" (signed out: opens the sign-in popover; signed in: /dashboard); module previews link to
the real routes. Proof: the thesis registry of 368 food establishments mapped from OpenStreetMap (type, barangay, OSM
coordinates; `frontend/lib/landing-catalog.ts`, built by `docs/official-dataset/v2-osm/build_landing_catalog.py`)
and the system's real methods. Constraints: catalog only on the public page (no litres, hot spots or forecast values:
the API needs sign-in and the backend stays untouched); no establishment names; CHEMCAD/biodiesel shown as a
separate study with placeholders "awaiting CHEMCAD data" until the user supplies results; three +
@react-three/fiber v8 approved (landing only, lazy, 2D fallback without WebGL); reduced motion honoured.
Unresolved: CHEMCAD results (user to supply); research-significance wording for the user to confirm.

## Direction contract

THESIS: The page is the city seen from above at night, a living plate of Batangas City with the registry's
368 establishments glowing where they stand; every section is the same ground lit a different way. It refuses
the category default: centred headline over a row of feature cards on a black-and-neon field.

OWN-WORLD: Canopy-night ground (#06140F to #0B231B), forest #123D32 fields, emerald #2FBF7A light, lime
#C5F24A as the one signal colour, oil gold #F2C94C for WCO. Satellite imagery duotoned forest-to-lime. Glass
panels (forest tint, 14px blur, lime hairline) float over the plate. Geologica display, Geist text, Geist Mono
for figures and provenance tags (CATALOG, SYNTHETIC, AWAITING DATA).

STORY: The visitor sees the real city and its establishments, learns what ATLAS answers (where WCO
concentrates, what each site will produce, how to collect it), sees each capability work, follows the cycle
from frying pan to biodiesel study, reads the catalog's actual make-up, understands the limits, and opens a
module.

FIRST VIEWPORT: Full-bleed 3D satellite plate of Batangas City tilted ~50°, hex columns (establishments per
cell) and glowing type-coloured markers; glass nav on top; left glass column with the headline at ~64px,
one line of sub copy, "Explore ATLAS" primary and "See how it works"; bottom-right glass legend with the three
type filters (counts 266/59/43) that light their markers; legend note "OpenStreetMap locations; no volumes".

FORM: Layered night-plate: one 3D ground, glass instruments over it. seed: none (pinned) — "a cohesive forest
green, emerald, lime, and dark aesthetic", "Incorporate glassmorphism, layered layouts, subtle gradients",
"Hero: ... interactive 3D centerpiece", answered: "3D Batangas City map" as the hero.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
