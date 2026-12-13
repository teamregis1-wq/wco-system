# Basemaps

All basemaps are configured in one place: `frontend/lib/map/basemaps.ts` (`BASEMAPS`).
The first enabled entry is the default. Each entry carries its tile URL, the
attribution shown on the map whenever it is active, and an `enabled` flag, so a
provider can be turned off in one line. Every map in the app (workspace map, print
sheets, location picker, route maps, live navigation) takes its tiles from this
config through `components/map/BasemapTiles.tsx`.

| Basemap | Provider | Status | Attribution shown on the map |
|---|---|---|---|
| Light (default) | CARTO Positron (`light_all` raster) | Enabled **when `NEXT_PUBLIC_CARTO_KEY` is set** | © OpenStreetMap contributors, © CARTO |
| Streets | OpenStreetMap standard tiles | Enabled (default while no CARTO key is set) | © OpenStreetMap contributors |
| Satellite | Esri World Imagery (keyless endpoint) | Enabled (project owner's decision, 29 Nov 2026) | Tiles © Esri — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community |

The basemap choice appears in the map's Layers menu and in Settings. The user's
choice is stored in this browser (`atlas.prefs`, field `basemapV2`); with no choice
the default applies.

## CARTO Positron (light): terms of use (read 29 November 2026)

Sources: [CartoDB/basemap-styles README](https://github.com/CartoDB/basemap-styles),
[CARTO Basemap Terms](https://carto.com/legal/basemap-terms/) (last updated 29 September 2026),
[CARTO basemaps API key page](https://carto.com/basemaps/apikey/),
[CARTO attributions](https://carto.com/attributions).

- **An API key is required.** "An API key is required to use CARTO basemaps. Requests
  without a key are served with an 'API key required' watermark." The key is free and
  issued by email without an account at https://carto.com/basemaps/apikey/. Keys must be
  your own (Terms §8).
- **Free limits** (Terms §12, per calendar month UTC, across all of a customer's keys,
  raster and vector together):
  - Non-commercial use ("personal, educational, academic, research and non-profit use",
    §1): fair-use limit of **5,000,000 tile requests per month**.
  - Commercial use (a site/app offered for a fee, generating revenue, or run by a business
    in the course of its trade, §1.g): **1,000,000 tile requests per month**; above that a
    paid Basemaps Commercial plan is required (§3.e, §12.d).
  - This thesis prototype is academic, non-commercial use.
- **Other conditions:** free access is revocable and may be rate-limited (§3.c); no
  server-side proxying or caching of tiles (§9.c(iii)); no client-side caching longer than
  30 days (§9.c(ii)); no redistribution or bulk extraction (§9.c(i)); the watermark on
  unkeyed requests must not be removed (§3.d).
- **Attribution (required, §13):** "© OpenStreetMap contributors, © CARTO", visible on the
  map itself, with OpenStreetMap linking to its copyright page and CARTO linking to
  https://carto.com/attribution/.
- **Tile URL:** `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=KEY`,
  subdomains `a`–`d`, zoom 0–20, `@2x` retina tiles via `{r}`.

### To enable it

1. Request a free key at https://carto.com/basemaps/apikey/ (with the project's own email).
2. Put it in `frontend/.env.local`: `NEXT_PUBLIC_CARTO_KEY=...`
3. Restart the frontend (`npm run dev` / rebuild). Positron then becomes the default.

## OpenStreetMap standard tiles (streets)

- Data © OpenStreetMap contributors, ODbL. Attribution is required and is always shown.
- The public tile servers are run on donated resources and are governed by the
  OSMF Tile Usage Policy: heavy use needs its own tile server. That suits a thesis
  demonstration, not a production deployment.

## Esri World Imagery (satellite): terms of use

**Status: enabled on the project owner's decision (29 November 2026) for this
non-commercial academic project. The licensing concern below still stands and should
be resolved before any public or production deployment.** The keyless endpoint is
`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`.

Findings (November 2026):

1. **Esri's own pages could not be read.** The terms-of-use summary
   (`downloads2.esri.com/arcgisonline/docs/tou_summary.pdf`) now redirects to a
   general documentation page, and the developer blog returned HTTP 403. The
   statements below are second-hand.
2. **Keyless use is for Esri customers.** In the leaflet-providers licensing
   discussion (issue #204, November 2024), a member of Esri's developer-experience
   team wrote that the unauthenticated endpoints "can be used by Esri customers
   using ArcGIS Online, ArcGIS Pro, and a few other products, but can not be used
   by non-Esri customers". The same thread quotes Esri's terms summary: "If you do
   not have Esri software, you must purchase an ArcGIS or Developer subscription."
3. **The documented route for other apps** is a free ArcGIS Location Platform
   account (location.arcgis.com) with an API key, using the authenticated basemap
   endpoints, with a monthly free allowance (at the time, 2,000,000 tiles) "for
   commercial and non-profit use".
4. **Attribution:** "Tiles © Esri — Source: Esri, Vantor, Earthstar Geographics, and the
   GIS User Community", always shown while the layer is active.

To move to the documented route: create a free ArcGIS Location Platform account,
generate an API key restricted to this site's domain, and switch the `satellite`
entry to the authenticated basemap tile endpoint with that key.

Sources consulted:

- [leaflet-providers issue #204: Question Around Esri Licensing](https://github.com/leaflet-extras/leaflet-providers/issues/204)
- [Esri Community: Inquiry About World Imagery](https://community.esri.com/t5/arcgis-location-platform-developers-ques/inquiry-about-world-imagery/td-p/1569266) (thread body did not render)
- [Esri blog: Open source developers, time to upgrade to the new ArcGIS basemap layer service](https://www.esri.com/arcgis-blog/products/developers/developers/open-source-developers-time-to-upgrade-to-the-new-arcgis-basemap-layer-service) (HTTP 403 when fetched)
- [ArcGIS Developers: Basemaps](https://developers.arcgis.com/documentation/mapping-and-location-services/mapping/basemaps/)
