#!/usr/bin/env bash
# Build one regional tile pack end-to-end (resumable; skips finished stages).
# Usage: bash pipeline/build_pack.sh <pack-id>
#
# Strategy notes (for 8 GB machines / memory-capped Codespaces):
#   * `osmium extract` memory scales with the highest node ID in its input, not
#     the bbox size. So we first make a padded single-pass `simple` extract,
#     renumber IDs (drops the max ID to the local object count), then run a
#     cheap `complete_ways` extract on the renumbered file. This is far lighter
#     than complete_ways on the full country file and keeps ways complete.
#   * process_osm runs 4-way sharded over the GeoJSONSeq and merges layers.
#   * process_ob only reads Open Buildings tiles touching the pack bbox.
set -euo pipefail
REGION="${1:?pack id}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
B=data/build
PY="${TZ_PY:-$HOME/.venvs/tz/bin/python}"
mkdir -p "$B" public/tiles

get_bbox() { "$PY" -c "from pipeline.common import REGIONS; b=REGIONS['$REGION']['bbox']; print(','.join(map(str,b)))"; }
get_pad()  { "$PY" -c "from pipeline.common import REGIONS; a,b,c,d=REGIONS['$REGION']['bbox']; print(','.join(map(str,(a-0.6,b-0.6,c+0.6,d+0.6))))"; }

if [ ! -f "$B/.${REGION}_osm.done" ]; then
  if [ ! -s "$B/$REGION.osm.geojsonseq" ]; then
    if [ -s "$B/$REGION.filtered.osm.pbf" ]; then
      echo "=== export (resume) $(date +%T)"
      osmium export "$B/$REGION.filtered.osm.pbf" -f geojsonseq -o "$B/$REGION.osm.geojsonseq" --overwrite
      rm -f "$B/$REGION.filtered.osm.pbf"
    else
      if [ ! -s "$B/$REGION.osm.pbf" ]; then
        echo "=== simple extract pad $(date +%T)"
        osmium extract --strategy=simple -b "$(get_pad)" "$B/tanzania.osm.pbf" -o "/tmp/${REGION}_pad.osm.pbf" --overwrite
        echo "=== renumber $(date +%T)"
        osmium renumber "/tmp/${REGION}_pad.osm.pbf" -o "/tmp/${REGION}_renum.osm.pbf" --overwrite
        rm -f "/tmp/${REGION}_pad.osm.pbf"
        echo "=== complete_ways $(date +%T)"
        osmium extract --strategy=complete_ways -b "$(get_bbox)" "/tmp/${REGION}_renum.osm.pbf" -o "$B/$REGION.osm.pbf" --overwrite
        rm -f "/tmp/${REGION}_renum.osm.pbf"
      fi
      echo "=== tags-filter $(date +%T)"
      osmium tags-filter "$B/$REGION.osm.pbf" \
        w/building,highway,waterway,water,natural,landuse,leisure,place,amenity,shop,tourism,historic,healthcare,office,man_made,aeroway \
        n/place,natural,amenity,shop,tourism,historic,healthcare,office,leisure,railway,public_transport,aeroway \
        r/building,waterway,natural,landuse,leisure,place,amenity,shop,tourism,historic,healthcare,office,aeroway \
        -o "$B/$REGION.filtered.osm.pbf" --overwrite
      rm -f "$B/$REGION.osm.pbf"
      echo "=== export $(date +%T)"
      osmium export "$B/$REGION.filtered.osm.pbf" -f geojsonseq -o "$B/$REGION.osm.geojsonseq" --overwrite
      rm -f "$B/$REGION.filtered.osm.pbf"
    fi
  fi
  echo "=== process_osm (4 shards) $(date +%T)"
  rm -rf /tmp/${REGION}_shards_* /tmp/${REGION}_out_* /tmp/${REGION}_log_*
  split -n l/4 -d --additional-suffix=.geojsonseq "$B/$REGION.osm.geojsonseq" "/tmp/${REGION}_shards_"
  pids=()
  for f in /tmp/${REGION}_shards_*.geojsonseq; do
    tag=$(basename "$f" .geojsonseq)
    "$PY" pipeline/process_osm.py "$f" "/tmp/${REGION}_out_${tag}" > "/tmp/${REGION}_log_${tag}.log" 2>&1 &
    pids+=($!)
  done
  fail=0
  for p in "${pids[@]}"; do wait "$p" || fail=1; done
  if [ "$fail" != 0 ]; then echo "process_osm failed"; tail -20 /tmp/${REGION}_log_*.log; exit 1; fi
  for layer in buildings_osm roads water waterway landuse places pois peaks islands airport; do
    cat /tmp/${REGION}_out_*/$layer.geojsonl > "$B/$layer.geojsonl"
  done
  grep -h "OSM layer counts" /tmp/${REGION}_log_*.log || true
  rm -rf /tmp/${REGION}_shards_* /tmp/${REGION}_out_* /tmp/${REGION}_log_*
  rm -f "$B/$REGION.osm.geojsonseq"
  touch "$B/.${REGION}_osm.done"
fi

if [ ! -f "$B/.${REGION}_ob.done" ]; then
  echo "=== process_ob $(date +%T)"
  "$PY" pipeline/process_ob.py "$REGION" 2>&1 | tail -12
  touch "$B/.${REGION}_ob.done"
fi

if [ ! -s "public/tiles/$REGION.pmtiles" ]; then
  echo "=== land/ocean $(date +%T)"
  rm -f "$B/land.geojsonl" "$B/ocean.geojsonl"
  if echo " tanga lindi mtwara " | grep -q " $REGION "; then
    # Coastal packs need an accurate coastline + sea polygon from OSM land polygons.
    # shellcheck disable=SC2046
    "$PY" pipeline/make_region_land.py "$REGION" $(get_bbox | tr ',' ' ') 2>&1 | tail -3
  else
    # Inland packs: land fills the whole bbox, no ocean layer.
    "$PY" - "$REGION" <<'PY'
import json, sys
from pathlib import Path
sys.path.insert(0, "pipeline")
from common import REGIONS
min_lon, min_lat, max_lon, max_lat = REGIONS[sys.argv[1]]["bbox"]
ring = [[min_lon, min_lat], [max_lon, min_lat], [max_lon, max_lat], [min_lon, max_lat], [min_lon, min_lat]]
feat = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"class": "land"}}
Path("data/build/land.geojsonl").write_text(json.dumps(feat, separators=(",", ":")) + "\n", encoding="utf-8")
PY
  fi
  echo "=== build_tiles $(date +%T)"
  bash pipeline/build_tiles.sh "$REGION" 2>&1 | tail -25
  rm -f "$B/$REGION.mbtiles"
fi
echo "=== PACK DONE $REGION $(date +%T)"
ls -lh "public/tiles/$REGION.pmtiles"
df -h "$ROOT" | tail -1
