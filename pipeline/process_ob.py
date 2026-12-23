#!/usr/bin/env python3
"""Filter Google Open Buildings polygons for a region and merge with OSM footprints."""
import csv
import gzip
import json
import sys
import time
from pathlib import Path

from shapely import wkt
from shapely.geometry import mapping
from shapely.strtree import STRtree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import REGIONS, estimate_levels_height

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "data" / "build"
OB_DIR = ROOT / "data" / "ob"

CONF_MIN = 0.70
MIN_AREA = 8.0


def load_osm_buildings():
    geoms = []
    path = BUILD / "buildings_osm.geojsonl"
    if path.exists():
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                try:
                    f = json.loads(line)
                    from shapely.geometry import shape
                    g = shape(f["geometry"])
                    if not g.is_empty:
                        geoms.append(g)
                except Exception:
                    continue
    print(f"Loaded {len(geoms)} OSM buildings for dedupe")
    return geoms


def tile_bbox(name: str):
    """Lat/lon bounding box of an S2 level-6 Open Buildings tile (or None)."""
    token = name.split("_")[0]
    try:
        import math
        import s2sphere

        cid = s2sphere.CellId.from_token(token).parent(6)
        b = s2sphere.Cell(cid).get_rect_bound()
        return (
            math.degrees(b.lng().lo()),
            math.degrees(b.lat().lo()),
            math.degrees(b.lng().hi()),
            math.degrees(b.lat().hi()),
        )
    except Exception:
        return None


def tile_touches(name: str, bbox) -> bool:
    tb = tile_bbox(name)
    if tb is None:
        return True
    min_lon, min_lat, max_lon, max_lat = bbox
    pad = 0.02
    return not (
        tb[2] < min_lon - pad
        or tb[0] > max_lon + pad
        or tb[3] < min_lat - pad
        or tb[1] > max_lat + pad
    )


def main(region: str = "dar"):
    bbox = REGIONS[region]["bbox"]
    min_lon, min_lat, max_lon, max_lat = bbox
    osm_geoms = load_osm_buildings()
    tree = STRtree(osm_geoms) if osm_geoms else None

    out_path = BUILD / "buildings_ob.geojsonl"
    out = open(out_path, "w", encoding="utf-8")

    n_read = n_bbox = n_conf = n_area = n_dup = n_out = 0
    t0 = time.time()

    files = sorted(fp for fp in OB_DIR.glob("*_buildings.csv.gz") if tile_touches(fp.name, bbox))
    print("OB files:", [f.name for f in files], flush=True)
    for fp in files:
        with gzip.open(fp, "rt", encoding="utf-8", newline="") as gz:
            reader = csv.reader(gz)
            for row in reader:
                n_read += 1
                if len(row) < 5:
                    continue
                try:
                    lat = float(row[0])
                    lon = float(row[1])
                except ValueError:
                    continue  # header or malformed
                if not (min_lat - 0.01 <= lat <= max_lat + 0.01 and min_lon - 0.01 <= lon <= max_lon + 0.01):
                    continue
                n_bbox += 1
                try:
                    conf = float(row[3])
                    area = float(row[2])
                except ValueError:
                    continue
                if conf < CONF_MIN:
                    continue
                n_conf += 1
                if area < MIN_AREA:
                    continue
                n_area += 1
                try:
                    geom = wkt.loads(row[4])
                except Exception:
                    continue
                if geom.is_empty:
                    continue
                if not geom.is_valid:
                    geom = geom.buffer(0)
                    if geom.is_empty:
                        continue
                if tree is not None:
                    cand = tree.query(geom, predicate="intersects")
                    if len(cand):
                        dup = False
                        for idx in cand:
                            og = osm_geoms[int(idx)]
                            inter = geom.intersection(og).area
                            if inter >= 0.3 * geom.area:
                                dup = True
                                break
                        if dup:
                            n_dup += 1
                            continue
                levels, height = estimate_levels_height(area, f"{lon:.5f},{lat:.5f}")
                feat = {
                    "type": "Feature",
                    "geometry": mapping(geom),
                    "properties": {
                        "height": height,
                        "levels": levels,
                        "kind": "yes",
                        "src": "ob",
                        "conf": round(conf, 3),
                    },
                }
                out.write(json.dumps(feat, separators=(",", ":")) + "\n")
                n_out += 1
                if n_out % 200000 == 0:
                    print(f"  kept {n_out} ({time.time()-t0:.0f}s)", flush=True)
    out.close()
    print(json.dumps({
        "read": n_read, "in_bbox": n_bbox, "conf_pass": n_conf,
        "area_pass": n_area, "duplicates_of_osm": n_dup, "written": n_out,
        "seconds": round(time.time() - t0, 1),
    }))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dar")
