#!/usr/bin/env python3
"""Split an osmium-exported GeoJSONSeq file into map layers."""
import json
import os
import sys
from collections import Counter
from pathlib import Path

from shapely.geometry import shape, mapping

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import estimate_levels_height, parse_length_m, parse_levels

ROOT = Path(__file__).resolve().parent.parent
BUILD = Path(os.environ.get("TZ_BUILD_DIR", str(ROOT / "data" / "build")))
BUILD.mkdir(parents=True, exist_ok=True)

ROAD_CLASS = {
    "motorway": "motorway",
    "motorway_link": "motorway",
    "trunk": "trunk",
    "trunk_link": "trunk",
    "primary": "primary",
    "primary_link": "primary",
    "secondary": "secondary",
    "secondary_link": "secondary",
    "tertiary": "tertiary",
    "tertiary_link": "tertiary",
    "residential": "minor",
    "unclassified": "minor",
    "living_street": "minor",
    "road": "minor",
    "pedestrian": "minor",
    "service": "service",
    "track": "track",
    "path": "path",
    "footway": "footway",
    "steps": "steps",
    "cycleway": "path",
}

LANDUSE_CLASS = {
    "park": "park",
    "garden": "garden",
    "nature_reserve": "park",
    "recreation_ground": "park",
    "pitch": "park",
    "stadium": "park",
    "golf_course": "park",
    "forest": "forest",
    "wood": "forest",
    "grass": "grass",
    "grassland": "grass",
    "meadow": "grass",
    "farmland": "farmland",
    "orchard": "farmland",
    "plantation": "farmland",
    "residential": "residential",
    "industrial": "industrial",
    "commercial": "industrial",
    "retail": "industrial",
    "cemetery": "park",
    "scrub": "forest",
    "wetland": "park",
    "beach": "park",
    "sand": "park",
}

PLACE_CLASSES = {
    "city", "town", "village", "suburb", "quarter", "neighbourhood",
    "hamlet", "isolated_dwelling",
}

WATERWAY_CLASSES = {"river", "stream", "canal", "drain", "ditch", "riverbank"}

# Words that mark a building as an iconic landmark even when its height is unknown.
ICONIC_KEYS = (
    "twin tower", "towers", "tower", "pension", "pspf", "psssf", "mkapa",
    "mafao", "golden plaza", "exim", "nbc house", "ips building",
    "harbourside", "port tower", "airport hotel", "clock tower",
    # Zanzibar / Stone Town landmarks.
    "house of wonders", "beit al-ajaib", "old fort", "ngome kongwe",
    "sultan", "beit el-sahel", "cathedral", "wonders", "fort", "palace",
)

# Real-world height overrides (metres) for known landmarks,
# matched case-insensitively against the OSM name tag.
# Value = (height_m, kind) or (height_m, kind, floors) when floors are known.
ICONIC_HEIGHTS = {
    # PSPF Commercial Towers (CTBUH: 152.7 m, 35 floors) — OSM name is
    # "Public Service Pension Fund", so the old "pspf" key never matched.
    "public service pension fund": (152.7, "tower", 35),
    "pspf": (152.7, "tower", 35),
    "twin tower": (152.7, "tower", 35),
    # Tanzania Ports Authority HQ "One Stop Centre" (157 m, 40 floors).
    "tanzania ports authority": (157, "tower", 40),
    "tpa one step": (157, "tower", 40),
    "mkapa": (105, "tower"),
    "pension tower": (105, "tower"),
    "mafao": (72, "tower"),
    "golden plaza": (58, "tower"),
    "exim": (72, "tower"),
    "nbc house": (46, "tower"),
    "ips building": (36, "tower"),
    "airport hotel": (40, "hotel"),
    "clock tower": (30, "tower"),
    # Zanzibar landmarks (Stone Town).
    "house of wonders": (25, "tower"),
    "beit al-ajaib": (25, "tower"),
    "old fort": (12, "tower"),
    "ngome kongwe": (12, "tower"),
    "sultan's palace": (18, "tower"),
    "beit el-sahel": (18, "tower"),
    "christ church cathedral": (22, "tower"),
    "anglican cathedral": (22, "tower"),
}

# Words that mark a building as NOT a landmark (schools, clinics, churches,
# mosques, etc.) even if the name otherwise matches an iconic key.
NON_LANDMARK_WORDS = (
    "school", "secondary", "primary", "hospital", "clinic",
    "church", "mosque", "shule",
)


def is_named_tower(name_l: str) -> bool:
    """True when the name looks like a genuine tower/landmark building."""
    return not any(w in name_l for w in NON_LANDMARK_WORDS)

POI_AMENITY = {
    "hospital": "health", "clinic": "health", "doctors": "health", "dentist": "health",
    "pharmacy": "health",
    "school": "education", "university": "education", "college": "education",
    "kindergarten": "education", "library": "education",
    "restaurant": "food", "cafe": "food", "bar": "food", "fast_food": "food",
    "food_court": "food", "pub": "food", "biergarten": "food", "ice_cream": "food",
    "bank": "finance", "atm": "finance", "bureau_de_change": "finance",
    "fuel": "fuel", "charging_station": "fuel",
    "police": "civic", "fire_station": "civic", "post_office": "civic",
    "townhall": "civic", "courthouse": "civic", "prison": "civic",
    "place_of_worship": "worship", "marketplace": "market",
    "bus_station": "transport", "ferry_terminal": "transport", "taxi": "transport",
    "theatre": "culture", "cinema": "culture", "nightclub": "culture",
    "community_centre": "culture", "arts_centre": "culture",
}

POI_TOURISM = {
    "hotel": "lodging", "hostel": "lodging", "guest_house": "lodging", "motel": "lodging",
    "museum": "culture", "gallery": "culture", "attraction": "attraction",
    "theme_park": "attraction", "zoo": "attraction", "aquarium": "attraction",
    "viewpoint": "attraction", "information": "info",
}

POI_LEISURE = {
    "stadium": "sport", "sports_centre": "sport", "swimming_pool": "sport",
    "fitness_centre": "sport", "golf_course": "sport", "marina": "transport",
}


def poi_class(p):
    """Return (class, kind) for a named POI, or None."""
    amenity = p.get("amenity")
    if amenity in POI_AMENITY:
        return POI_AMENITY[amenity], str(amenity)
    tourism = p.get("tourism")
    if tourism in POI_TOURISM:
        return POI_TOURISM[tourism], str(tourism)
    shop = p.get("shop")
    if shop and shop != "no":
        return "shop", str(shop)
    leisure = p.get("leisure")
    if leisure in POI_LEISURE:
        return POI_LEISURE[leisure], str(leisure)
    historic = p.get("historic")
    if historic and historic != "no":
        return "historic", str(historic)
    healthcare = p.get("healthcare")
    if healthcare and healthcare != "no":
        return "health", str(healthcare)
    railway = p.get("railway")
    if railway in ("station", "halt"):
        return "transport", str(railway)
    if p.get("public_transport") == "station":
        return "transport", "station"
    if p.get("office") and p.get("office") != "no":
        return "office", str(p.get("office"))
    return None


def props_of(feature):
    """osmium export may nest tags under 'tags' or put them at top level."""
    p = feature.get("properties") or {}
    tags = p.get("tags") if isinstance(p.get("tags"), dict) else None
    if tags:
        merged = dict(p)
        merged.update(tags)
        return merged
    return p


def main(src: str, out_dir: str | None = None):
    counts = Counter()
    out_root = Path(out_dir) if out_dir else BUILD
    out_root.mkdir(parents=True, exist_ok=True)
    outs = {name: open(out_root / f"{name}.geojsonl", "w", encoding="utf-8") for name in
            ["buildings_osm", "roads", "water", "waterway", "landuse", "places",
             "pois", "peaks", "islands", "airport"]}

    def emit(layer, geom, props):
        feat = {
            "type": "Feature",
            "geometry": mapping(geom),
            "properties": props,
        }
        outs[layer].write(json.dumps(feat, ensure_ascii=False, separators=(",", ":")) + "\n")
        counts[layer] += 1

    with open(src, "r", encoding="utf-8") as fh:
        for line in fh:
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
            p = props_of(f)
            gtype = g.get("type")
            is_poly = gtype in ("Polygon", "MultiPolygon")
            is_line = gtype in ("LineString", "MultiLineString")
            is_point = gtype == "Point"
            try:
                geom = shape(g)
            except Exception:
                continue
            if geom.is_empty:
                continue

            # ---- peaks (points) ----
            if is_point and p.get("natural") == "peak" and p.get("name"):
                props = {"name": str(p["name"])}
                if p.get("ele"):
                    try:
                        props["ele"] = int(round(float(str(p["ele"]).replace(",", "").split()[0])))
                    except ValueError:
                        pass
                emit("peaks", geom, props)
                continue

            # ---- islands (polygons) ----
            if is_poly and p.get("place") in ("island", "islet") and not p.get("building"):
                props = {}
                if p.get("name"):
                    props["name"] = str(p["name"])
                emit("islands", geom, props)
                continue

            # ---- named POIs (points or polygon centroids) ----
            if (is_point or is_poly) and p.get("name"):
                pc = poi_class(p)
                if pc is not None:
                    pt = geom if is_point else geom.representative_point()
                    emit("pois", pt, {
                        "name": str(p["name"]),
                        "class": pc[0],
                        "kind": pc[1],
                    })

            # ---- airport surfaces (runways, taxiways, aprons) ----
            aw = p.get("aeroway")
            if aw in ("runway", "taxiway", "apron", "helipad", "parking_position"):
                shape_kind = "area" if is_poly else ("line" if is_line else None)
                if shape_kind and not geom.is_valid:
                    geom = geom.buffer(0)
                if shape_kind and not geom.is_empty:
                    props = {"class": str(aw), "shape": shape_kind}
                    if p.get("ref"):
                        props["ref"] = str(p["ref"])
                    emit("airport", geom, props)
                if aw in ("runway", "apron") and is_poly:
                    continue  # pure surface, not a building
                # thin taxiway lines fall through so they are not lost

            # ---- buildings (polygons) ----
            b = p.get("building")
            if not b and aw in ("terminal", "hangar"):
                b = str(aw)
            if is_poly and b and str(b).lower() != "no":
                if not geom.is_valid:
                    geom = geom.buffer(0)
                if geom.is_empty:
                    continue
                area = geom.area * (111320.0 ** 2) * 0.99  # rough m^2 at equator
                if area < 6:
                    continue
                height = parse_length_m(p.get("height"))
                levels = parse_levels(p.get("building:levels"))
                if height is None and levels is not None:
                    height = round(levels * 3.1 + 0.5, 2)
                if height is None:
                    c = geom.centroid
                    levels, height = estimate_levels_height(area, f"{c.x:.5f},{c.y:.5f}")
                elif levels is None:
                    levels = max(1, round(height / 3.1))
                height = min(max(height, 2.6), 300.0)
                out = {
                    "height": round(float(height), 2),
                    "levels": int(levels),
                    "kind": str(b),
                    "src": "osm",
                }
                if p.get("name"):
                    out["name"] = str(p["name"])
                # ---- landmarks: boost real heights of named iconic towers ----
                name_l = str(p["name"]).lower() if p.get("name") else ""
                if name_l:
                    is_tall = out["levels"] >= 5 or out["height"] >= 22
                    is_iconic = any(k in name_l for k in ICONIC_KEYS)
                    if (is_tall or is_iconic) and is_named_tower(name_l):
                        for key, entry in ICONIC_HEIGHTS.items():
                            if key in name_l:
                                h, kind = entry[0], entry[1]
                                floors = entry[2] if len(entry) > 2 else None
                                out["height"] = max(out["height"], h)
                                if floors:
                                    out["levels"] = int(max(out["levels"], floors))
                                else:
                                    out["levels"] = int(max(out["levels"], round(h / 3.1)))
                                out["kind"] = kind
                                break
                        if aw == "terminal":
                            out["kind"] = "airport_terminal"
                            out["height"] = max(out["height"], 16)
                        out["lm"] = 1
                emit("buildings_osm", geom, out)
                continue

            # ---- roads (lines) ----
            hw = p.get("highway")
            if is_line and hw in ROAD_CLASS:
                out = {"class": ROAD_CLASS[hw]}
                if p.get("name"):
                    out["name"] = str(p["name"])
                if p.get("oneway") in ("yes", "1", "-1", "true"):
                    out["oneway"] = 1
                emit("roads", geom, out)
                continue

            # ---- waterways (lines) ----
            ww = p.get("waterway")
            if is_line and ww in WATERWAY_CLASSES:
                emit("waterway", geom, {"class": ww})
                continue

            # ---- water polygons ----
            if is_poly and (
                p.get("natural") == "water"
                or p.get("waterway") == "riverbank"
                or p.get("landuse") in ("reservoir", "basin")
                or p.get("water") is not None
            ):
                emit("water", geom, {"class": str(p.get("water") or "water")})
                continue

            # ---- landuse / parks ----
            if is_poly:
                cls = None
                for key in ("leisure", "landuse", "natural"):
                    val = p.get(key)
                    if val and val in LANDUSE_CLASS:
                        cls = LANDUSE_CLASS[val]
                        break
                if cls:
                    emit("landuse", geom, {"class": cls})
                    continue

            # ---- places (points) ----
            pl = p.get("place")
            if is_point and pl in PLACE_CLASSES and p.get("name"):
                emit("places", geom, {"name": str(p["name"]), "class": pl})
                continue

    for fh in outs.values():
        fh.close()
    print("OSM layer counts:", dict(counts))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(BUILD / "dar.osm.geojsonseq"),
         sys.argv[2] if len(sys.argv) > 2 else None)
