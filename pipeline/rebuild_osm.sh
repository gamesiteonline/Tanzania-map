#!/usr/bin/env bash
# Re-filter Dar es Salaam OSM extract with POI tags, export layers and re-tile.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "[1/5] tags-filter $(date +%T)"
osmium tags-filter data/build/dar.osm.pbf \
  w/building,highway,waterway,water,natural,landuse,leisure,place,amenity,shop,tourism,historic,healthcare,office,man_made,aeroway \
  n/place,natural,amenity,shop,tourism,historic,healthcare,office,leisure,railway,public_transport,aeroway \
  r/building,waterway,natural,landuse,leisure,place,amenity,shop,tourism,historic,healthcare,office,aeroway \
  -o data/build/dar.filtered.osm.pbf --overwrite

echo "[2/5] export $(date +%T)"
osmium export data/build/dar.filtered.osm.pbf -f geojsonseq -o data/build/dar.osm.geojsonseq --overwrite

echo "[3/5] process $(date +%T)"
~/.venvs/tz/bin/python pipeline/process_osm.py data/build/dar.osm.geojsonseq
rm -f data/build/dar.osm.geojsonseq

echo "[4/5] tiles $(date +%T)"
if [ ! -f data/land/land-polygons-split-4326/land_polygons.shp ] && [ -f data/land/land-polygons-split-4326.zip ]; then
  unzip -o -q data/land/land-polygons-split-4326.zip -d data/land/
fi
if [ -f data/land/land-polygons-split-4326/land_polygons.shp ]; then
  ~/.venvs/tz/bin/python pipeline/make_region_land.py dar
fi
bash pipeline/build_tiles.sh dar

echo "[5/5] done $(date +%T)"
