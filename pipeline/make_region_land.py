#!/usr/bin/env python3
"""Build accurate regional land + ocean polygons from OSM land polygons.

Reads OSM land-polygon shapefiles (full resolution, 4326) that cover the
region's bounding box, clips them to the region bbox, and writes:

  data/build/land.geojsonl   - land inside the bbox (for the 'land' layer)
  data/build/ocean.geojsonl  - bbox minus land (for the 'ocean' layer)

The ocean layer is drawn over the coarse country overview land so the
detailed coastline wins inside a region's bbox.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from shapely.geometry import box, shape, mapping
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
BUILD = Path(os.environ.get("TZ_BUILD_DIR", str(ROOT / "data" / "build")))
LAND_DIR = Path(os.environ.get("TZ_LAND_DIR", str(ROOT / "data" / "land")))

REGION_BBOX = {
    "dar": (38.62, -7.30, 39.58, -6.50),
    "pwani": (38.30, -8.30, 39.65, -5.85),
    "zanzibar": (39.15, -6.60, 39.95, -5.65),
}


def read_land(bbox):
    xmin, ymin, xmax, ymax = bbox
    shps = sorted(LAND_DIR.rglob("land_polygons.shp"))
    if not shps:
        raise SystemExit(f"No shapefiles found in {LAND_DIR}")
    geoms = []
    with tempfile.TemporaryDirectory() as td:
        for shp in shps:
            out = Path(td) / (shp.stem + ".geojsonseq")
            subprocess.run(
                [
                    "ogr2ogr", "-f", "GeoJSONSeq",
                    "-clipsrc", str(xmin), str(ymin), str(xmax), str(ymax),
                    "-lco", "RS=YES",
                    str(out), str(shp),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
            )
            if not out.exists():
                continue
            raw = out.read_bytes().replace(b"\x1e", b"\n")
            for line in raw.split(b"\n"):
                line = line.strip()
                if not line:
                    continue
                try:
                    f = json.loads(line)
                except json.JSONDecodeError:
                    continue
                g = f.get("geometry")
                if not g:
                    continue
                try:
                    geom = shape(g)
                except Exception:
                    continue
                if geom.is_empty:
                    continue
                if not geom.is_valid:
                    geom = geom.buffer(0)
                geoms.append(geom)
    if not geoms:
        raise SystemExit("No land geometry clipped to bbox")
    land = unary_union(geoms).intersection(box(*bbox))
    if not land.is_valid:
        land = land.buffer(0)
    return land


def main():
    region = sys.argv[1] if len(sys.argv) > 1 else "dar"
    bbox = REGION_BBOX.get(region)
    if len(sys.argv) >= 6:
        bbox = tuple(float(v) for v in sys.argv[2:6])
    if not bbox:
        raise SystemExit(f"Unknown region {region!r}; pass bbox args or add it to REGION_BBOX")
    BUILD.mkdir(parents=True, exist_ok=True)

    land = read_land(bbox)
    # Drop sub-metre slivers and keep the coastline smooth at city zooms.
    land = land.simplify(0.00001, preserve_topology=True)
    ocean = box(*bbox).difference(land)
    if not ocean.is_valid:
        ocean = ocean.buffer(0)

    with open(BUILD / "land.geojsonl", "w", encoding="utf-8") as out:
        out.write(json.dumps({
            "type": "Feature",
            "geometry": mapping(land),
            "properties": {"class": "land"},
        }, separators=(",", ":")) + "\n")
    with open(BUILD / "ocean.geojsonl", "w", encoding="utf-8") as out:
        out.write(json.dumps({
            "type": "Feature",
            "geometry": mapping(ocean),
            "properties": {"class": "ocean"},
        }, separators=(",", ":")) + "\n")
    print(f"region land: {land.geom_type} {land.bounds} area={land.area:.5f}")
    print(f"region ocean: {ocean.geom_type} area={ocean.area:.5f}")


if __name__ == "__main__":
    main()
