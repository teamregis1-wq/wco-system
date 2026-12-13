#!/usr/bin/env bash
# Build both OSRM images (fastest + shortest) for Batangas City.
#
#   ./build.sh                 build wco-osrm:car and wco-osrm:car-shortest
#   ./build.sh --run           …and start them on ports 5001 (fastest) and 5002 (shortest)
#   REGISTRY=ghcr.io/you ./build.sh --push   …and push both images
#
# Environment overrides: BBOX (lng_min,lat_min,lng_max,lat_max), PBF_URL, TAG_PREFIX, REGISTRY.
set -euo pipefail
cd "$(dirname "$0")"

BBOX="${BBOX:-120.92,13.50,121.22,13.90}"
PBF_URL="${PBF_URL:-https://download.geofabrik.de/asia/philippines-latest.osm.pbf}"
TAG_PREFIX="${TAG_PREFIX:-wco-osrm}"
RUN=0; PUSH=0
for arg in "$@"; do
  case "$arg" in
    --run) RUN=1 ;;
    --push) PUSH=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

mkdir -p data
if [ ! -s data/philippines-latest.osm.pbf ]; then
  echo "Downloading the Philippines extract from Geofabrik (once)…"
  curl -fL --retry 3 -o data/philippines-latest.osm.pbf.part "$PBF_URL"
  mv data/philippines-latest.osm.pbf.part data/philippines-latest.osm.pbf
fi

for profile in car car-shortest; do
  echo "── Building ${TAG_PREFIX}:${profile}"
  docker build --build-arg PROFILE="$profile" --build-arg BBOX="$BBOX" -t "${TAG_PREFIX}:${profile}" .
  if [ "$PUSH" = 1 ]; then
    : "${REGISTRY:?set REGISTRY, e.g. ghcr.io/<user>}"
    docker tag "${TAG_PREFIX}:${profile}" "${REGISTRY}/${TAG_PREFIX}:${profile}"
    docker push "${REGISTRY}/${TAG_PREFIX}:${profile}"
  fi
done

if [ "$RUN" = 1 ]; then
  docker rm -f wco-osrm-fastest wco-osrm-shortest >/dev/null 2>&1 || true
  docker run -d --name wco-osrm-fastest  -p 5001:5000 "${TAG_PREFIX}:car"
  docker run -d --name wco-osrm-shortest -p 5002:5000 "${TAG_PREFIX}:car-shortest"
  echo "Fastest:  http://localhost:5001   Shortest: http://localhost:5002"
  echo "In backend/.env set  OSRM_FASTEST_URL=http://localhost:5001  OSRM_SHORTEST_URL=http://localhost:5002"
fi
