"""Shared helpers for the Tanzania 3D Explorer data pipeline."""
import hashlib
import math

# Region bounding boxes: (min_lon, min_lat, max_lon, max_lat)
REGIONS = {
    "dar": {
        "name": "Dar es Salaam",
        "bbox": (38.62, -7.30, 39.58, -6.50),
        "center": (39.268, -6.812),
    },
    "zanzibar": {
        "name": "Zanzibar",
        "bbox": (38.95, -6.60, 39.90, -4.70),
        "center": (39.35, -5.95),
    },
    "pwani": {
        "name": "Pwani",
        "bbox": (38.20, -8.00, 39.80, -6.20),
        "center": (38.90, -6.90),
    },
    "dodoma": {
        "name": "Dodoma",
        "bbox": (35.20, -6.80, 36.40, -5.90),
        "center": (35.74, -6.17),
    },
    "morogoro": {
        "name": "Morogoro",
        "bbox": (35.75, -10.00, 38.95, -5.85),
        "center": (37.66, -6.82),
    },
    "arusha": {
        "name": "Arusha & Kilimanjaro",
        "bbox": (34.75, -4.55, 37.95, -1.90),
        "center": (36.70, -3.30),
    },
    "tanga": {
        "name": "Tanga",
        "bbox": (36.70, -6.75, 39.30, -4.25),
        "center": (39.10, -5.07),
    },
    "singida": {
        "name": "Singida & Manyara",
        "bbox": (33.80, -6.70, 37.30, -4.50),
        "center": (34.80, -5.10),
    },
    "tabora": {
        "name": "Tabora",
        "bbox": (31.00, -6.90, 34.20, -4.00),
        "center": (32.80, -5.02),
    },
    "kigoma": {
        "name": "Kigoma",
        "bbox": (29.20, -6.90, 31.30, -2.80),
        "center": (29.63, -4.88),
    },
    "lake": {
        "name": "Kagera & Geita",
        "bbox": (30.50, -3.40, 32.95, -1.00),
        "center": (31.60, -2.20),
    },
    "shinyanga": {
        "name": "Shinyanga",
        "bbox": (31.90, -4.15, 33.50, -2.30),
        "center": (33.00, -3.55),
    },
    "simiyu": {
        "name": "Simiyu",
        "bbox": (33.40, -4.15, 34.95, -2.30),
        "center": (33.95, -2.85),
    },
    "mwanza": {
        "name": "Mwanza & Mara",
        "bbox": (32.30, -2.80, 35.10, -1.00),
        "center": (33.40, -1.95),
    },
    "katavi": {
        "name": "Katavi & Rukwa",
        "bbox": (30.40, -9.30, 32.95, -6.80),
        "center": (31.55, -7.90),
    },
    "mbeya": {
        "name": "Mbeya & Songwe",
        "bbox": (32.40, -9.70, 34.40, -7.00),
        "center": (33.40, -8.60),
    },
    "iringa": {
        "name": "Iringa",
        "bbox": (34.00, -9.20, 36.20, -6.80),
        "center": (35.50, -7.70),
    },
    "njombe": {
        "name": "Njombe",
        "bbox": (34.00, -10.70, 35.80, -8.80),
        "center": (34.80, -9.60),
    },
    "ruvuma": {
        "name": "Ruvuma",
        "bbox": (34.50, -11.90, 37.30, -9.20),
        "center": (35.65, -10.50),
    },
    "lindi": {
        "name": "Lindi",
        "bbox": (36.20, -11.00, 39.85, -8.00),
        "center": (38.20, -9.60),
    },
    "mtwara": {
        "name": "Mtwara",
        "bbox": (38.60, -11.85, 40.65, -9.60),
        "center": (39.60, -10.60),
    },
}


def estimate_levels_height(area_m2: float, key: str):
    """Deterministic height estimate for a footprint without height tags.

    Dar es Salaam is overwhelmingly low-rise, so the prior is 1-2 storeys,
    with larger footprints (warehouses, malls, offices) allowed to grow.
    """
    h = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16)
    r = h % 1000
    if area_m2 < 20:
        levels = 1
    elif area_m2 < 55:
        levels = 1 + (1 if r < 120 else 0)
    elif area_m2 < 120:
        levels = 1 + (1 if r < 380 else 0)
    elif area_m2 < 260:
        levels = 2 + (1 if r < 300 else 0)
    elif area_m2 < 600:
        levels = 2 + (r % 3)
    elif area_m2 < 1500:
        levels = 3 + (r % 3)
    else:
        levels = 4 + (r % 5)
    height = round(levels * 3.1 + 0.5 + (r % 100) / 100.0 * 1.4, 2)
    return levels, height


def parse_length_m(value):
    """Parse an OSM height-like value into metres (returns None if unknown)."""
    if value is None:
        return None
    s = str(value).strip().lower().replace(",", ".")
    if not s:
        return None
    # Some mappers use semicolons for multiple values: take the first.
    s = s.split(";")[0].strip()
    m = None
    try:
        if "ft" in s or "feet" in s or "'" in s:
            m = float(s.replace("feet", "").replace("ft", "").replace("'", "").strip()) * 0.3048
        elif "m" in s:
            m = float(s.replace("meters", "").replace("meter", "").replace("m", "").strip())
        else:
            m = float(s)
    except ValueError:
        return None
    if not math.isfinite(m) or m <= 0:
        return None
    return m


def parse_levels(value):
    if value is None:
        return None
    s = str(value).strip().split(";")[0].strip().lower()
    try:
        lv = float(s)
    except ValueError:
        return None
    if not math.isfinite(lv) or lv <= 0:
        return None
    return int(round(lv))
