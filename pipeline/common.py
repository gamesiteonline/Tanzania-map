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
