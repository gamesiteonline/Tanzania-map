#!/usr/bin/env bash
# Build the country-wide low-zoom overview tiles (tanzania.pmtiles) used in plane mode.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PMTILES="$HOME/.local/bin/pmtiles"
RAW="data/raw/tanzania.osm.pbf"
C="data/country"
mkdir -p "$C" data/raw public/tiles

echo "[1/6] download $(date +%T)"
curl -sL -o "$RAW" https://download.geofabrik.de/africa/tanzania-latest.osm.pbf

echo "[2/6] filter $(date +%T)"
osmium tags-filter "$RAW" \
  w/highway,waterway,water,natural,landuse,leisure,place \
  n/place,natural \
  r/waterway,natural,landuse,leisure,place \
  -o "$C/tz.filtered.osm.pbf" --overwrite
rm -f "$RAW"

echo "[3/6] export $(date +%T)"
osmium export "$C/tz.filtered.osm.pbf" -f geojsonseq -o "$C/tz.osm.geojsonseq" --overwrite
rm -f "$C/tz.filtered.osm.pbf"

echo "[4/6] process $(date +%T)"
TZ_BUILD_DIR="$C" ~/.venvs/tz/bin/python pipeline/process_osm.py "$C/tz.osm.geojsonseq"
rm -f "$C/tz.osm.geojsonseq" "$C/buildings_osm.geojsonl" "$C/pois.geojsonl"

# Country land polygon (from make_land.py output) + all OSM island polygons.
if [ -f "data/build/land_country.geojsonl" ]; then
  cat "data/build/land_country.geojsonl" "$C/islands.geojsonl" > "$C/land_all.geojsonl" 2>/dev/null || cp "data/build/land_country.geojsonl" "$C/land_all.geojsonl"
fi

echo "[5/6] tiles $(date +%T)"
LAYERS=()
for layer in roads water waterway landuse places peaks land_all; do
  if [ -s "$C/$layer.geojsonl" ]; then
    out_layer="$layer"
    if [ "$layer" = "land_all" ]; then out_layer="land"; fi
    LAYERS+=(-L "$out_layer:$C/$layer.geojsonl")
  fi
done

tippecanoe \
  -o "$C/tanzania.mbtiles" -f \
  --minimum-zoom=4 --maximum-zoom=11 \
  --drop-densest-as-needed \
  --simplify-only-low-zooms \
  --force \
  "${LAYERS[@]}"

rm -f public/tiles/tanzania.pmtiles
"$PMTILES" convert "$C/tanzania.mbtiles" public/tiles/tanzania.pmtiles
echo "[6/6] done $(date +%T)"
ls -lh public/tiles/tanzania.pmtiles
