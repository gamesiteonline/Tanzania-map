#!/usr/bin/env bash
# Build PMTiles for one region from processed GeoJSONSeq layers.
set -euo pipefail
REGION="${1:-dar}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PMTILES="$HOME/.local/bin/pmtiles"
B="data/build"

# Merge OSM + Open Buildings footprints into one buildings layer.
if [ -f "$B/buildings_osm.geojsonl" ] && [ -f "$B/buildings_ob.geojsonl" ]; then
  cat "$B/buildings_osm.geojsonl" "$B/buildings_ob.geojsonl" > "$B/buildings.geojsonl"
elif [ -f "$B/buildings_osm.geojsonl" ]; then
  cp "$B/buildings_osm.geojsonl" "$B/buildings.geojsonl"
elif [ -f "$B/buildings_ob.geojsonl" ]; then
  cp "$B/buildings_ob.geojsonl" "$B/buildings.geojsonl"
fi

LAYERS=()
for layer in buildings roads water waterway landuse places pois peaks land ocean airport; do
  if [ -s "$B/$layer.geojsonl" ]; then
    LAYERS+=(-L "$layer:$B/$layer.geojsonl")
  fi
done

echo "Running tippecanoe with layers: ${LAYERS[*]}"
tippecanoe \
  -o "$B/$REGION.mbtiles" -f \
  --minimum-zoom=6 --maximum-zoom=15 \
  --drop-densest-as-needed \
  --simplify-only-low-zooms \
  --force \
  "${LAYERS[@]}"

rm -f "public/tiles/$REGION.pmtiles"
"$PMTILES" convert "$B/$REGION.mbtiles" "public/tiles/$REGION.pmtiles"
"$PMTILES" show "public/tiles/$REGION.pmtiles" | head -20 || true
ls -lh "public/tiles/$REGION.pmtiles"
