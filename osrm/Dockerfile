# syntax=docker/dockerfile:1
#
# Self-hosted OSRM for WCO Atlas: Batangas City road network, MLD pipeline.
#
# One Dockerfile, two images (two Railway services):
#   PROFILE=car           fastest routes   (stock car.lua: weight = "routability" ≈ travel time)
#   PROFILE=car-shortest  shortest routes  (car.lua with weight_name = 'distance')
#
#   docker build --build-arg PROFILE=car          -t wco-osrm:car .
#   docker build --build-arg PROFILE=car-shortest -t wco-osrm:car-shortest .
#
# The processed graph is baked into the image, so a container starts in
# seconds and needs no volume. See README.md.

ARG OSRM_IMAGE=ghcr.io/project-osrm/osrm-backend:v5.27.1

# ── 1. Philippines extract → clipped to Batangas City + ~5 km buffer ─────────
FROM debian:bookworm-slim AS clip
ARG PBF_URL=https://download.geofabrik.de/asia/philippines-latest.osm.pbf
# osmium order: LEFT,BOTTOM,RIGHT,TOP (lng_min,lat_min,lng_max,lat_max).
# Batangas City (incl. Verde Island) ≈ 120.97–121.17 E, 13.55–13.85 N, plus ~5 km.
ARG BBOX=120.92,13.50,121.22,13.90
RUN apt-get update \
 && apt-get install -y --no-install-recommends osmium-tool curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /data
# build.sh / build.ps1 download the extract once into ./data; a fresh clone
# (e.g. a Railway build) has only data/.gitkeep and downloads it here instead.
COPY data/ /in/
RUN set -eux; \
    if [ -s /in/philippines-latest.osm.pbf ]; then \
        cp /in/philippines-latest.osm.pbf ph.osm.pbf; \
    else \
        curl -fL --retry 3 --retry-delay 5 -o ph.osm.pbf "$PBF_URL"; \
    fi; \
    osmium extract --bbox "$BBOX" --strategy smart --set-bounds -o batangas.osm.pbf ph.osm.pbf; \
    rm ph.osm.pbf; \
    osmium fileinfo batangas.osm.pbf

# ── 2. Preprocess with the chosen profile (MLD: extract → partition → customize)
FROM ${OSRM_IMAGE} AS build
ARG PROFILE=car
COPY --from=clip /data/batangas.osm.pbf /data/batangas.osm.pbf
# car-shortest.lua = the image's own car.lua with ONLY the routing weight changed
# ('routability' → 'distance'), so it always matches this OSRM version. The build
# fails if the edit did not apply.
RUN set -eux; \
    case "$PROFILE" in car|car-shortest) ;; \
        *) echo "PROFILE must be 'car' or 'car-shortest', got '$PROFILE'" >&2; exit 1 ;; \
    esac; \
    sed -E "s/(weight_name[[:space:]]*=[[:space:]]*)'[a-z_]+'/\1'distance'/" /opt/car.lua > /opt/car-shortest.lua; \
    grep -Eq "weight_name[[:space:]]*=[[:space:]]*'distance'" /opt/car-shortest.lua; \
    ! grep -Eq "weight_name[[:space:]]*=[[:space:]]*'routability'" /opt/car-shortest.lua; \
    osrm-extract -p "/opt/${PROFILE}.lua" /data/batangas.osm.pbf; \
    osrm-partition /data/batangas.osrm; \
    osrm-customize /data/batangas.osrm; \
    rm /data/batangas.osm.pbf

# ── 3. Runtime ───────────────────────────────────────────────────────────────
FROM ${OSRM_IMAGE}
ARG PROFILE=car
ENV OSRM_PROFILE=${PROFILE}
LABEL org.opencontainers.image.title="wco-osrm-${PROFILE}" \
      org.opencontainers.image.description="OSRM (${PROFILE}) for Batangas City, WCO Atlas"
COPY --from=build /data /data
EXPOSE 5000
# Railway injects $PORT. --max-table-size covers the Collector Finder's
# table requests; --max-alternatives lets the fastest server return alternatives.
CMD ["sh", "-c", "exec osrm-routed --algorithm mld --ip 0.0.0.0 --port ${PORT:-5000} --max-table-size 1000 --max-viaroute-size 500 --max-alternatives 3 /data/batangas.osrm"]
