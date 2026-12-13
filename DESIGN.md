---
name: WCO Atlas (ATLAS) public landing
description: Batangas City's used cooking oil on one living map, the city at night as a lit plate with glass instruments over it.
colors:
  canopy-night: "#06140F"
  canopy-night-raised: "#0B231B"
  forest-field: "#123D32"
  emerald-light: "#2FBF7A"
  signal-lime: "#C5F24A"
  signal-lime-hover: "#D3F76E"
  oil-gold: "#F2C94C"
  moonlit-ink: "#E8F3EC"
  ink-muted: "#B9CCC2"
  ink-faint: "#8FA89B"
  line: "rgba(232, 243, 236, 0.12)"
  line-strong: "rgba(232, 243, 236, 0.22)"
  lime-hairline: "rgba(197, 242, 74, 0.16)"
  type-restaurant: "#F2C94C"
  type-fast-food: "#5AD98F"
  type-fried-food: "#6FB1E8"
typography:
  display:
    fontFamily: "Geologica, Geist, system-ui, sans-serif"
    fontSize: "clamp(2.3rem, 3.9vw, 3.7rem)"
    fontWeight: 600
    lineHeight: 1.03
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Geologica, Geist, system-ui, sans-serif"
    fontSize: "clamp(2rem, 3.5vw, 3.35rem)"
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Geologica, Geist, system-ui, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  figure:
    fontFamily: "Geologica, Geist, system-ui, sans-serif"
    fontSize: "clamp(2.2rem, 3.6vw, 3.2rem)"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  lead:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "clamp(1.02rem, 1.25vw, 1.14rem)"
    fontWeight: 400
    lineHeight: 1.62
  body:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Geist Mono, ui-monospace, Consolas, monospace"
    fontSize: "10.5px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.07em"
rounded:
  tag: "6px"
  row: "12px"
  inset: "14px"
  tab: "16px"
  nav: "18px"
  glass: "20px"
  pill: "999px"
spacing:
  section: "clamp(96px, 12vw, 168px)"
  gutter: "clamp(20px, 4vw, 48px)"
  container: "1240px"
  head-gap: "18px"
  sm: "14px"
  md: "24px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.signal-lime}"
    textColor: "{colors.canopy-night}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.signal-lime-hover}"
  button-primary-xl:
    height: "58px"
    padding: "0 30px"
  button-ghost:
    textColor: "{colors.moonlit-ink}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "48px"
  button-quiet:
    textColor: "{colors.moonlit-ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "40px"
  link:
    textColor: "{colors.signal-lime}"
  provenance-tag:
    textColor: "{colors.signal-lime}"
    typography: "{typography.label}"
    rounded: "{rounded.tag}"
    padding: "0 7px"
    height: "20px"
  provenance-tag-synthetic:
    textColor: "{colors.oil-gold}"
  glass-panel:
    backgroundColor: "{colors.forest-field}"
    textColor: "{colors.moonlit-ink}"
    rounded: "{rounded.glass}"
  nav:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.nav}"
    height: "64px"
  segmented-option-selected:
    backgroundColor: "{colors.signal-lime}"
    textColor: "{colors.canopy-night}"
    rounded: "{rounded.pill}"
    height: "40px"
---

# Design System: WCO Atlas (ATLAS) public landing

Scope: this system governs the public landing at `/` (`frontend/app/page.tsx`, `frontend/components/atlas-landing/`), the Persuade surface. Every rule is scoped under the `.al` root class (and `html.al-smooth` while the page is mounted). The authenticated workspace (all other routes under `frontend/app` and `frontend/components`) keeps its own established light, operate-mode styling and is not restyled by anything here. The `wco-print-*` classes are frozen and out of scope.

## Overview

**Creative North Star: "The Night Plate"**

The page is Batangas City seen from above at night: one dark, living ground with the registry's 120 establishments glowing where they stand, and every section is that same ground lit a different way. A 3D city plate (react-three-fiber) fills the hero; quieter 2D echoes of the map drift behind later sections, sit in the close, and fill the data and module previews. Over that ground float glass instruments: forest-tinted, blurred, edged with a lime hairline.

Density is unhurried: tall sections, one idea per section, a balanced display headline and one lead paragraph. Interaction is real rather than decorative: legends filter markers, tabs swap capabilities, a slider resizes a density band, a step list drives the cycle, each with a 2D SVG fallback when WebGL is unavailable. Honesty is part of the look: every figure and picture carries a monospace provenance tag, simulated results say they are simulations, and no number is invented.

**Key Characteristics:**
- One dark ground (canopy night) with radial pools of emerald, lime or gold light per section.
- Glass panels as the only container: 20px corners, 14px blur, lime hairline.
- Lime is the one signal colour; gold means oil and synthetic data.
- Geologica display, Geist text, Geist Mono for data, code and provenance only.
- Every figure carries a provenance tag; the footer carries the key.
- Motion is transform-only and settles; reduced motion renders static.

## Colors

A night palette of green-blacks and forest, lit by emerald, one lime signal and an oil gold.

### Primary
- **Signal Lime** (signal-lime): the one action and signal colour. Primary buttons, links, focus rings, selection, the selected step, forecast lines, the active route line, selected segmented options. Its hover is a lighter lime (signal-lime-hover).

### Secondary
- **Emerald Light** (emerald-light): the light the city gives off. Historical series, the cycle ring, ambient radial pools, chain swatches.

### Tertiary
- **Oil Gold** (oil-gold): the oil itself and anything synthetic. The droplet, the SYNTHETIC tag, limit-list bullets, the CHEMCAD node on the cycle ring.

### Neutral
- **Canopy Night** (canopy-night): page ground, scrollbar track, text on lime.
- **Canopy Night Raised** (canopy-night-raised): the top-of-page radial glow, preview backgrounds, data-section band.
- **Forest Field** (forest-field): the tint inside glass panels.
- **Moonlit Ink** (moonlit-ink): primary text. **Ink Muted** (ink-muted): lead and secondary copy. **Ink Faint** (ink-faint): captions, credits, hints.
- **Line / Line Strong / Lime Hairline**: dividers inside panels, ghost-button and chip borders, the glass edge.

### Data coding
- **Type colours** (type-restaurant, type-fast-food, type-fried-food): the workspace's establishment marker colours brightened for the dark ground, so a visitor meets the same coding after signing in. Used only for establishment type, always with a text label.

### Named Rules
**The One Signal Rule.** Lime is the only colour that means "act here" or "this is selected". No second accent competes with it.

**The Gold Means Oil Rule.** Gold marks the oil and synthetic data. It is never a decorative highlight.

## Typography

**Display Font:** Geologica (variable, via `--al-display`, falling back to Geist)
**Body Font:** Geist
**Label/Mono Font:** Geist Mono

**Character:** Geologica's compact, slightly technical grotesque sets tight, balanced headlines; Geist keeps text calm; Geist Mono reads as instrument output.

### Hierarchy
- **Display** (600, clamp 2.3 to 3.7rem, 1.03): the hero headline only.
- **Headline** (600, clamp 2 to 3.35rem, 1.04, max 20ch, balanced): section titles; the close enlarges to 2.4 to 4.4rem at 16ch.
- **Title** (600, 1.2 to 1.75rem by context): panel and tab-stage titles, claims.
- **Figure** (Geologica 500, clamp 2.2 to 3.2rem, tabular): ledger figures.
- **Lead** (400, clamp 1.02 to 1.14rem, 1.62, max 62ch, ink-muted): the one paragraph under a section headline.
- **Body** (16px, 1.55); dense panel copy steps down to 13.5 to 15.5px.
- **Label** (Geist Mono 600, 10.5px, 0.07em, uppercase by content): provenance tags; mono at 11.5 to 13px also sets record keys, counters and code.

### Named Rules
**The Mono Is Data Rule.** Monospace appears only for figures, counts, code identifiers and provenance tags, never for headings or decorative labels.

**The Headline Stands Alone Rule.** A section opens with its headline. There is no eyebrow or kicker line above it.

## Layout

One centred container (max 1240px, inline padding clamp 20 to 48px) inside tall sections (block padding clamp 96 to 168px). A section head is a headline plus lead, 18px apart, then clamp 36 to 64px to content. Content splits asymmetrically, usually 1.1fr / 0.9fr or 1.2fr / 0.8fr, never equal thirds of cards. The hero is full-bleed at 100svh (700 to 1100px) with the headline glass column left and the legend glass bottom-right over the plate. The nav is fixed, inset 12 to 28px from the edges, 64px tall, transparent until scrolled.

Breakpoints: 1100px (nav links hide; capability tabs become a horizontal scroller; ledger to 3 columns), 900px (all two-column splits stack; the close plate hides), 820px (hero stacks: copy, plate gap, legend as a 3-up grid), 560px (ledger to 2 columns, tighter panels). Touch targets stay at 40px or more (44 to 48px for primary controls).

## Elevation & Depth

Depth comes from the ground and the glass, not from stacked cards. The plate sits at the back (fixed, masked, parallaxed at 0.32 opacity behind later sections); glass panels float above it with a long, soft drop shadow; tooltips and the nav sit highest. Shadows are always diffuse and dark, or lime glows on lime elements.

### Shadow Vocabulary
- **Glass float** (`0 30px 60px -30px rgba(0,0,0,0.7), 0 2px 6px rgba(0,0,0,0.25)`): every glass panel.
- **Preview lift** (`0 40px 80px -36px rgba(0,0,0,0.85)`): the tilted module preview.
- **Nav scrolled** (`0 18px 40px -24px rgba(0,0,0,0.8)`): nav once scrolled.
- **Lime glow** (`0 10px 28px -14px rgba(197,242,74,0.7)`, hover `0 18px 36px -14px rgba(197,242,74,0.75)`): primary button only.

### Named Rules
**The One Ground Rule.** There is one ground, the city plate. Sections change its lighting (radial emerald, lime or gold pools), never swap it for a new background world.

## Shapes

Soft, generous corners that scale with the container: tags 6px, rows and tooltips 12px, inset cards and maps 14px, tabs and previews 16px, nav 18px, glass panels 20px, and full pills for buttons, chips and segmented options. Borders are 1px hairlines; dashed borders mean absent or unselected (a filtered-out type); a dotted border marks a simulation. Markers and swatches are circles.

## Components

### Buttons
- **Shape:** full pill (999px), 48px tall (58px in the xl hero/close size, 40px for glass and quiet).
- **Primary:** lime fill, canopy-night text, 600 weight, lime glow; hover lifts 2px, lightens and nudges the trailing arrow 3px.
- **Ghost:** transparent with a line-strong border; hover turns border and text lime.
- **Glass / Quiet:** faint ink fill and line-strong border for secondary in-panel actions; pressed quiet buttons turn lime.
- **Active:** scale 0.97. **Disabled:** 50% opacity.
- Icons are lucide-react only.

### Links
- Lime, 600, underline at 35% lime offset 5px; hover fills the underline and slides the arrow 4px.

### Provenance tag (signature)
- Monospace pill (20px tall, 6px corners) naming where a value comes from: CATALOG, MODELED, FORECAST, ROAD, STRAIGHT, METHOD, SCHEMATIC, ILLUSTRATION, SYNTHETIC, SIMULATED. Colour family by meaning: lime for catalog, emerald-mint for modeled/forecast, dotted emerald-mint for simulated (CHEMCAD), sky for road/straight, ink for method/schematic/illustration, gold for synthetic. The title attribute gives a one-line meaning. The footer lists every tag with its meaning.

### Glass panel
- Forest-tint gradient, 14px blur with 1.25 saturation, lime hairline, 20px corners, glass-float shadow, plus a faint lime spotlight that follows the pointer. Used for the hero copy, legend, capability stage, ledger, charts, limits and module dock. Internal padding 24 to 40px.

### Tabs, chips and segmented options
- Vertical tabs (capabilities) and dock tabs (modules): transparent until hover; selected gets a lime 7 to 9% wash, lime border and lime icon.
- Chips and segmented options: pill, line-strong border; checked segmented option is solid lime with night text.

### Navigation
- Fixed floating bar, 64px, brand left, centred pill links (ink-muted, hover ink on faint fill), auth right. Becomes glass on scroll. Links hide below 1100px.

### Results table (CHEMCAD)
- Hairline table under the molecule: type with its class swatch, then right-aligned mono ranges (lowest–highest of the type's samples), units in small mono under each header, a SIMULATED tag in the caption and the caveats beside a module link. Below 560px each type becomes a block with a label per value.

### 3D stage
- Each scene (city plate, droplet, molecule, cycle) is lazy-loaded and renders a 2D SVG equivalent until WebGL is ready or when it is unavailable.

## Do's and Don'ts

### Do:
- **Do** put a provenance tag beside every figure, chart and picture, and keep the footer key complete.
- **Do** keep WCO volumes labelled SYNTHETIC and CHEMCAD results labelled SIMULATED, with their caveats (methyl oleate only, not a fuel test, not a measurement of a listed establishment).
- **Do** use lime for the one action or selection in view, and gold only for oil and synthetic.
- **Do** give every 3D scene a 2D SVG fallback and keep it lazy.
- **Do** keep reveals transform-only (translate 16 to 30px, 1.1s on the expo-out ease) so content is never hidden, and render static under reduced motion.
- **Do** scope every landing rule under `.al`.

### Don't:
- **Don't** fabricate or round up a figure the catalog or a model did not produce.
- **Don't** place an eyebrow or kicker line above a headline.
- **Don't** use one-sided accent bars, gradient text, or cards nested inside cards.
- **Don't** use emoji or unicode glyphs as icons; use lucide-react.
- **Don't** set headings or decorative labels in monospace.
- **Don't** let landing styles leak into the workspace, or touch `wco-print-*` classes.
