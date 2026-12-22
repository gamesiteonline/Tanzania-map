#!/usr/bin/env python3
"""Write a land polygon layer for the region from geo-countries data."""
import json
import sys
from pathlib import Path

from shapely.geometry import shape, mapping

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
BUILD = ROOT / "data" / "build"
SRC = RAW / "countries.geojson"


def main():
    data = json.load(open(SRC, encoding="utf-8"))
    out = open(BUILD / "land_country.geojsonl", "w", encoding="utf-8")
    n = 0
    for f in data["features"]:
        if f["properties"].get("name") == "United Republic of Tanzania":
            geom = shape(f["geometry"])
            if not geom.is_valid:
                geom = geom.buffer(0)
            geom = geom.simplify(0.002, preserve_topology=True)
            feat = {"type": "Feature", "geometry": mapping(geom), "properties": {"name": "Tanzania"}}
            out.write(json.dumps(feat, separators=(",", ":")) + "\n")
            n += 1
    out.close()
    print("land features:", n)


if __name__ == "__main__":
    main()
