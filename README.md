# Tanzania 3D Explorer

An explorable 3D map of Tanzania **covering all 31 administrative regions**
(26 mainland regions + 5 Zanzibar regions), with extruded buildings, roads,
water, labels, POIs and terrain, streamed as PMTiles and rendered with
MapLibre GL JS. A **plane mode** lets you fly the whole country on autopilot or
by hand.

Coverage is delivered as 21 regional tile packs: 15 packs cover a single region
and 6 packs cover a pair of neighbouring regions (Arusha & Kilimanjaro,
Singida & Manyara, Kagera & Geita, Mwanza & Mara, Katavi & Rukwa, Mbeya & Songwe).
The region picker in the UI lists all 31 regions and maps each to its covering pack.

Data mix:
- **OpenStreetMap** — roads, places & POIs, water, landuse, islands, peaks, and mapped
  buildings with heights/levels where tagged.
- **Google Open Buildings (v3, CC BY 4.0)** — ML building footprints filling gaps
  where OSM has no footprint (confidence ≥ 0.70, deduplicated against OSM).
- **Natural Earth / geo-countries** — country land polygon and lakes for the
  country-wide overview.
- **AWS Terrain Tiles (Terrarium)** — elevation for 3D terrain.
- **MapLibre demo font server** — Noto Sans glyphs for labels.

## Run the app

```bash
npm install
npm run dev
```

Open http://localhost:5173. During `npm run dev`, any pack present in
`public/tiles/<pack>.pmtiles` is served straight from disk by the Vite dev
server (fast, Range-capable). Packs not present locally fall back to the
public R2 bucket (`VITE_TILES_BASE` overrides that base URL), so copy the pack
into `public/tiles/` for instant/offline local development. Tiles in
`public/tiles/` are gitignored; generate them with the pipeline below.

To preview a production build locally with local tiles (HTTP Range is required
by PMTiles; `serve.mjs` supports it):

```bash
VITE_TILES_BASE=http://localhost:4173/tiles npm run build
mkdir -p dist/tiles && cp public/tiles/dar.pmtiles dist/tiles/
node serve.mjs dist 4173
# open http://localhost:4173
```

## Controls

**Orbit mode**
- Drag to pan/orbit, right-drag to rotate & tilt, scroll to zoom.
- Click any building for height, levels, type and data source.
- Click the **region picker** (shows the current region name) to open the panel
  with all 31 administrative regions; picking one switches the tile pack and flies
  there. *Jump to* viewpoints fly to Dar es Salaam highlights.

**Plane mode** (press `P` or click **Plane mode**)
- Starts over Dar es Salaam on a grand-loop autopilot tour of Tanzania:
  Dar → Bagamoyo → Zanzibar → Tanga → Kilimanjaro → Arusha → Manyara → Mwanza →
  Kigoma → Tabora → Dodoma → Morogoro → Iringa → Mbeya → Songea → Mtwara → Lindi → Dar.
- `W` / `S` (or `↑` / `↓`) climb / dive, `A` / `D` (or `←` / `→`) bank & turn,
  `Shift` / `Ctrl` throttle up / down. Touching any flight key switches to manual.
- **Resume tour** re-enables autopilot, **Skip ahead** jumps to the next stop,
  `Esc` or **Exit** returns to orbit mode.
- Long cruise legs are time-compressed and zoom out to a country view; near each
  stop the plane slows down for a scenic pass.
- The aircraft itself is a real **GLB tourist-plane model** (single-engine light
  aircraft, CC BY 4.0 from polyfork.dev) rendered by a transparent three.js
  overlay in chase-cam view, with a spinning propeller, banking, pitch and bob.
  When zoomed out far enough a flat top-down sprite takes over to save GPU.
  During the tour, once the autopilot pulls back for cruise (or is within
  25 km of the next stop), the detailed tile source switches to the pack
  nearest that stop, so the destination's buildings load while the plane is
  still descending; exiting restores the selected region's pack.

### Loading speed notes

- Region packs are PMTiles streams: the browser only Range-downloads the tiles
  in view. The country overview pack (`tanzania.pmtiles`) is capped at zoom 10
  and its layers are hidden at camera zoom ≥ 12.55, so it no longer competes
  with the detailed region pack at city zooms. On the initial Dar es Salaam
  view this cut the download from ~14.4 MB / 57 requests to ~5.7 MB / 29.
- `index.html` preconnects to the R2 tile bucket and glyph CDN before the map
  bundle starts requesting data.
- MapLibre keeps tiles for 10 zoom levels (`maxTileCacheZoomLevels`) so the
  plane tour reuses tiles across zoom sweeps instead of re-downloading them.

## Build region tiles

Everything runs natively on Linux (tested on Ubuntu 24.04 and on a 2-core /
8 GB GitHub Codespace):

```bash
# 1. Toolchain
sudo apt-get install -y gdal-bin osmium-tool tippecanoe python3-venv
python3 -m venv ~/.venvs/tz && ~/.venvs/tz/bin/pip install s2sphere shapely pandas pyarrow
# pmtiles CLI: download a release binary from github.com/protomaps/go-pmtiles
# into ~/.local/bin/pmtiles

# 2. Fetch country data
mkdir -p data/raw data/ob data/build public/tiles
curl -L -o data/raw/countries.geojson https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson
curl -L -o data/build/tanzania.osm.pbf https://download.geofabrik.de/africa/tanzania-latest.osm.pbf
# Open Buildings S2 level-6 tiles covering Tanzania (58 tiles, ~2.6 GB):
# tokens = level-6 S2 cells intersecting the Tanzania polygon (see pipeline/README)
BASE=https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_6_gzip_no_header
for t in <tokens...>; do
  curl -L -o data/ob/${t}_buildings.csv.gz $BASE/${t}_buildings.csv.gz
done
# Land polygons for coastal packs (Natural Earth 1:10m, split at antimeridian):
# https://naciscdn.org/naturalearth/10m/physical/ne_10m_land.zip -> data/land/land-polygons-split-4326/

# 3. Build one pack end-to-end (resumable; skips finished stages)
bash pipeline/build_pack.sh dar
```

`pipeline/common.py` holds the bounding box and centre for every pack id:
`dar`, `pwani`, `zanzibar`, `morogoro`, `dodoma`, `arusha`, `tanga`, `singida`,
`tabora`, `kigoma`, `lake`, `shinyanga`, `simiyu`, `mwanza`, `katavi`, `mbeya`,
`iringa`, `njombe`, `ruvuma`, `lindi`, `mtwara`.

What `build_pack.sh <pack>` does:

1. **Low-memory OSM extract** — `osmium extract` memory scales with the highest
   node ID in its input, not the bbox size, so a direct `complete_ways` extract
   from the 675 MB country file can OOM on small machines. Instead it makes a
   padded (~0.6°) `--strategy=simple` extract, runs `osmium renumber` on that,
   then runs a cheap `--strategy=complete_ways` extract on the renumbered file.
2. **Filter + export** — `osmium tags-filter` keeps buildings, roads, waterways,
   water, landuse, places, POIs, peaks, tourism, historic, healthcare, office,
   man_made, aeroway and islands, exported to GeoJSONSeq.
3. **`process_osm.py`** — 4-way sharded over the GeoJSONSeq (optional output dir
   arg), merged into `buildings_osm/roads/water/waterway/landuse/places/pois/
   peaks/islands/airport` GeoJSONL layers.
4. **`process_ob.py <pack>`** — reads only Open Buildings tiles whose S2 bounds
   touch the pack bbox (`s2sphere`), keeps footprints in bbox with confidence
   ≥ 0.70 and area filters, and drops candidates that duplicate OSM footprints.
5. **Land / ocean layers** — coastal packs (`tanga`, `lindi`, `mtwara`) run
   `make_region_land.py <pack> <bbox>` against the Natural Earth land polygons
   (accurate coastline + sea polygon); inland packs get a simple bbox land fill.
6. **Tiles** — `build_tiles.sh` merges `buildings_osm` + `buildings_ob` into
   `buildings` and runs tippecanoe (zoom 6–15, `--drop-densest-as-needed`,
   `--simplify-only-low-zooms`), then converts the MBTiles to
   `public/tiles/<pack>.pmtiles` with the `pmtiles` CLI.

Coastal and island regions: `zanzibar` pack covers all 5 Zanzibar regions
(Unguja Urban/West, Unguja North, Unguja South, Pemba North, Pemba South).

`pipeline/build_country.sh` builds the country-wide low-zoom overview tiles
(`public/tiles/tanzania.pmtiles`, zoom 4–11) used outside the detailed region
tiles. `pipeline/make_land.py` builds that overview's land/lakes/labels.

### Notes

- **R2 upload size limit**: `wrangler r2 object put` rejects single objects over
  roughly 315 MB (`r2 object upload too large`). Keep each pack under that; the
  combined Shinyanga & Simiyu pack was split into `shinyanga` and `simiyu` packs
  for that reason.
- **Resumability**: `build_pack.sh` marks finished stages with
  `.data/build/.<pack>_osm.done` and `.<pack>_ob.done` markers, so re-running after
  an interrupted session skips completed work. Intermediate extracts and shards
  are cleaned up; the OSM/OB GeoJSONL layers are overwritten per pack.
- **Build time**: roughly 15–25 minutes per pack on a 2-core / 8 GB machine
  (biggest packs like `lake`, `mwanza`, `shinyanga` are slower in tippecanoe).

## Deploy (Cloudflare R2 + Pages)

Production builds stream tiles from the public `tanzania-tiles` R2 bucket by
default; put each PMTiles at the root of the bucket (e.g. `dar.pmtiles`) and
build with `VITE_TILES_BASE` to use a different bucket or CDN. (`npm run dev`
prefers any pack found in `public/tiles/` and only uses the bucket as a
fallback.)

```bash
# One-time: authenticate with OAuth (never paste credentials into chat)
npx wrangler login

# R2 bucket for tiles (CORS must allow GET/HEAD + Range from the Pages origin)
npx wrangler r2 bucket create tanzania-tiles
# --remote is REQUIRED: without it wrangler uploads to a local emulated bucket!
npx wrangler r2 object put tanzania-tiles/dar.pmtiles \
  --file public/tiles/dar.pmtiles --content-type application/octet-stream --remote
# verify range + CORS from the public bucket URL
curl -sI -r 0-99 https://pub-b6fbaa064c6844618cbe99a0a2b42c1a.r2.dev/dar.pmtiles

# Pages build + deploy (dist/tiles must be removed: Pages rejects files >25 MiB)
npm run deploy
```

## Layout

- `src/main.ts` — MapLibre map, camera controls, building inspector.
- `src/style.ts` — 3D style (land, overview, water, roads, extruded buildings,
  labels, peaks, POIs, country overview region labels).
- `src/flight.ts` — plane mode flight model, autopilot tour and flight HUD.
- `src/plane3d.ts` — three.js overlay that renders `public/models/plane.glb`
  (GLTFLoader) chasing the MapLibre camera; spinning propeller + attitude.
- `src/regions.ts` — all 31 administrative regions (centre, zoom, blurb, covering
  tile pack) + Dar es Salaam viewpoints.
- `public/overview.geojson` — country-wide land, lakes and region labels.
- `pipeline/` — data pipeline (OSM + Open Buildings → PMTiles); `build_pack.sh`
  drives one pack end-to-end, `common.py` lists every pack bbox, `process_ob.py`
  filters Open Buildings tiles by S2 bounds, `make_region_land.py` makes
  land/ocean layers for coastal packs.
- `public/tiles/` — generated region PMTiles + country overview (gitignored).
- `serve.mjs` — tiny static server with HTTP Range support for local previews.
