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

# Merge Natural Earth land with OSM island polygons.
if [ -f "$B/land.geojsonl" ] && [ -f "$B/islands.geojsonl" ]; then
  cat "$B/land.geojsonl" "$B/islands.geojsonl" > "$B/land_all.geojsonl"
elif [ -f "$B/land.geojsonl" ]; then
  cp "$B/land.geojsonl" "$B/land_all.geojsonl"
fi

LAYERS=()
for layer in buildings roads water waterway landuse places pois peaks land_all; do
  if [ -s "$B/$layer.geojsonl" ]; then
    out_layer="$layer"
    if [ "$layer" = "land_all" ]; then out_layer="land"; fi
    LAYERS+=(-L "$out_layer:$B/$layer.geojsonl")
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
"$PMTILES" show "public/tiles/$REGION.pmtiles" | head -20
ls -lh "public/tiles/$REGION.pmtiles"
