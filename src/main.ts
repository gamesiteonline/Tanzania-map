import {
  Map as MlMap,
  NavigationControl,
  ScaleControl,
  FullscreenControl,
  Popup,
  addProtocol,
  setWorkerUrl,
  type MapGeoJSONFeature,
  type LngLatLike,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import { buildStyle } from './style';
import localTileFiles from 'virtual:local-tiles';
import { makeFacadeImage, FACADE_IMAGE_ID } from './facade';
import { REGIONS, VIEWPOINTS, type Region } from './regions';
import { createFlightController } from './flight';
import './style.css';

setWorkerUrl(maplibreWorkerUrl);

const protocol = new Protocol();
addProtocol('pmtiles', protocol.tile);

const loadingEl = document.getElementById('loading')!;
const loadingDetail = document.getElementById('loading-detail')!;
const subtitleEl = document.getElementById('region-subtitle')!;
const regionNav = document.getElementById('region-nav')!;
const regionToggle = document.getElementById('region-toggle') as HTMLButtonElement;
const regionToggleLabel = document.getElementById('region-toggle-label')!;
const viewNav = document.getElementById('view-nav')!;

// Base for tiles stored in object storage (e.g. Cloudflare R2).
// Override with VITE_TILES_BASE at build time; defaults to the public R2 bucket
// so builds without a local .env (Codespace, CI) still resolve the tiles.
const DEFAULT_TILES_BASE = 'https://pub-b6fbaa064c6844618cbe99a0a2b42c1a.r2.dev';
const TILES_BASE = ((import.meta.env.VITE_TILES_BASE as string | undefined) || DEFAULT_TILES_BASE).trim().replace(/\/+$/, '');

// During `vite dev`, packs sitting in public/tiles are served straight from
// disk (instant, Range-capable) instead of streaming from R2. Production
// builds always use the bucket so the deployed bundle never points at files
// that are stripped from dist.
const LOCAL_TILE_FILES = new Set(localTileFiles);
const LOCAL_TILES_BASE = new URL('tiles/', window.location.href).href;

function useLocalTile(file: string): boolean {
  return import.meta.env.DEV && LOCAL_TILE_FILES.has(file);
}

function tileUrl(region: Region): string {
  const rel = region.tiles!;
  const file = rel.replace(/^tiles\//, '');
  if (useLocalTile(file)) return `${LOCAL_TILES_BASE}${file}`;
  if (!TILES_BASE) return new URL(rel, window.location.href).href;
  // R2 objects are stored at the bucket root (dar.pmtiles, not tiles/dar.pmtiles).
  return `${TILES_BASE}/${file}`;
}

const initial = REGIONS.find((r) => r.status === 'ready') ?? REGIONS[0];
const overviewUrl = new URL('overview.geojson', window.location.href).href;
const countryUrl = useLocalTile('tanzania.pmtiles')
  ? `${LOCAL_TILES_BASE}tanzania.pmtiles`
  : TILES_BASE
    ? `${TILES_BASE}/tanzania.pmtiles`
    : new URL('tiles/tanzania.pmtiles', window.location.href).href;

const map = new MlMap({
  container: 'map',
  style: buildStyle(tileUrl(initial), overviewUrl, countryUrl),
  center: initial.center,
  zoom: initial.zoom,
  pitch: initial.pitch,
  bearing: initial.bearing,
  minZoom: 4,
  maxZoom: 19,
  maxPitch: 85,
  attributionControl: false,
  canvasContextAttributes: { antialias: true },
  // Keep more loaded tiles around across zoom bands so the plane tour
  // (which sweeps 10.5 <-> 12.5) does not re-download tiles it already had.
  maxTileCacheZoomLevels: 10,
});

map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new ScaleControl({ maxWidth: 140, unit: 'metric' }), 'bottom-left');
map.addControl(new FullscreenControl(), 'top-right');

const popup = new Popup({
  closeButton: true,
  closeOnClick: false,
  maxWidth: '300px',
  className: 'building-popup',
  offset: 8,
});

const SOURCE_LABEL: Record<string, string> = {
  osm: 'OpenStreetMap',
  ob: 'Google Open Buildings',
};

function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string),
  );
}

function showBuildingPopup(feature: MapGeoJSONFeature, lngLat: LngLatLike) {
  const p = feature.properties ?? {};
  const height = Number(p.height ?? 0);
  const levels = Number(p.levels ?? 0);
  const kind = p.kind && p.kind !== 'yes' ? String(p.kind) : 'Building';
  const name = p.name ? String(p.name) : kind.replace(/_/g, ' ');
  const src = SOURCE_LABEL[String(p.src)] ?? String(p.src ?? 'Unknown');
  const conf = p.conf != null ? Number(p.conf) : null;

  popup.setLngLat(lngLat).setHTML(`
    <div class="popup-card">
      <div class="popup-kicker">${esc(src)}</div>
      <h3>${esc(name)}</h3>
      <dl>
        <div><dt>Height</dt><dd>${height.toFixed(1)} m</dd></div>
        <div><dt>Levels</dt><dd>${levels || Math.max(1, Math.round(height / 3.2))}</dd></div>
        <div><dt>Type</dt><dd>${esc(kind.replace(/_/g, ' '))}</dd></div>
        ${conf != null ? `<div><dt>Confidence</dt><dd>${(conf * 100).toFixed(0)}%</dd></div>` : ''}
      </dl>
    </div>
  `);
  popup.addTo(map);
}

// Register the facade texture at the earliest possible moment so the
// towers-facade layers always have their pattern image available.
map.once('style.load', () => {
  if (!map.hasImage(FACADE_IMAGE_ID)) {
    map.addImage(FACADE_IMAGE_ID, makeFacadeImage());
  }
});

map.on('load', () => {
  if (!map.hasImage(FACADE_IMAGE_ID)) {
    map.addImage(FACADE_IMAGE_ID, makeFacadeImage());
  }
  try {
    map.setTerrain({ source: 'terrain', exaggeration: 1.15 });
  } catch (err) {
    console.warn('Terrain unavailable:', err);
  }
});

let revealed = false;
function revealMap() {
  if (revealed) return;
  revealed = true;
  loadingEl.classList.add('hidden');
}

map.once('idle', revealMap);
map.once('load', revealMap);
// Safety net: never leave the loading card up if a source stalls.
window.setTimeout(revealMap, 6500);

map.on('error', (e) => {
  console.warn('Map error:', e.error?.message ?? e);
  if (loadingEl && !loadingEl.classList.contains('hidden')) {
    loadingDetail.textContent = 'some tiles failed to load — check console';
  }
});

let currentRegionId = initial.id;
let loadedPackFile = packFile(initial);

function packFile(region: Region): string {
  return (region.tiles ?? '').replace(/^tiles\//, '');
}

/** Point the detailed `tz` source at a region's pack without moving the camera. */
function loadPack(region: Region): boolean {
  if (region.status !== 'ready' || !region.tiles) return false;
  const file = packFile(region);
  if (file === loadedPackFile) return false;
  loadedPackFile = file;
  const src = map.getSource('tz') as { setUrl?: (url: string) => void };
  src.setUrl?.(`pmtiles://${tileUrl(region)}`);
  return true;
}

/** Nearest ready region to a point, used to follow the plane with the right pack. */
function regionNear(lng: number, lat: number): Region {
  let best = initial;
  let bestD = Infinity;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (const r of REGIONS) {
    if (r.status !== 'ready' || !r.tiles) continue;
    const dx = (r.center[0] - lng) * cosLat;
    const dy = r.center[1] - lat;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

const flight = createFlightController(map, {
  subtitleEl,
  onEnter: () => popup.remove(),
  // Restore the selected region's pack after the tour so "Exit plane" lands
  // back on the tiles of the region shown in the header.
  onExit: () => {
    const region = REGIONS.find((r) => r.id === currentRegionId) ?? initial;
    loadPack(region);
  },
  // Swap in the next stop's pack as soon as the autopilot starts its approach,
  // so those buildings load while the plane is still descending.
  onTargetApproach: (stop) => {
    loadPack(regionNear(stop.lng, stop.lat));
  },
});

map.on('click', 'buildings-3d', (e) => {
  if (flight.isActive()) return;
  const f = e.features?.[0];
  if (f) showBuildingPopup(f, e.lngLat);
});

map.on('click', 'buildings-3d-tall', (e) => {
  if (flight.isActive()) return;
  const f = e.features?.[0];
  if (f) showBuildingPopup(f, e.lngLat);
});

for (const id of ['towers-facade', 'towers-facade-tall']) {
  map.on('click', id, (e) => {
    if (flight.isActive()) return;
    const f = e.features?.[0];
    if (f) showBuildingPopup(f, e.lngLat);
  });
  map.on('mouseenter', id, () => {
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', id, () => {
    map.getCanvas().style.cursor = '';
  });
}

map.on('mouseenter', 'buildings-3d', () => {
  map.getCanvas().style.cursor = 'pointer';
});
map.on('mouseleave', 'buildings-3d', () => {
  map.getCanvas().style.cursor = '';
});

function setRegionPanel(open: boolean) {
  regionNav.hidden = !open;
  regionToggle.setAttribute('aria-expanded', String(open));
  regionToggle.classList.toggle('is-active', open);
}

function selectRegion(region: Region) {
  if (region.status !== 'ready') return;
  currentRegionId = region.id;
  subtitleEl.textContent = region.blurb;
  regionToggleLabel.textContent = region.name;
  for (const el of regionNav.querySelectorAll<HTMLButtonElement>('.chip')) {
    el.classList.toggle('is-active', el.dataset.regionId === region.id);
  }
  // Switch the region tiles source before flying to the new center,
  // otherwise the map keeps rendering the previous region's tiles.
  loadPack(region);
  map.flyTo({
    center: region.center,
    zoom: region.zoom,
    pitch: region.pitch,
    bearing: region.bearing,
    speed: 0.8,
    curve: 1.4,
    essential: true,
  });
}

function renderRegionNav() {
  regionNav.innerHTML = '';
  for (const region of REGIONS) {
    const btn = document.createElement('button');
    btn.className = `chip${region.status === 'ready' ? ' chip-ready' : ''}${
      region.id === currentRegionId ? ' is-active' : ''
    }`;
    btn.type = 'button';
    btn.disabled = region.status !== 'ready';
    btn.title = region.blurb;
    btn.dataset.regionId = region.id;
    btn.innerHTML = `<span class="chip-dot"></span>${esc(region.name)}${
      region.status === 'ready' ? '' : '<span class="chip-badge">soon</span>'
    }`;
    btn.addEventListener('click', () => {
      selectRegion(region);
      setRegionPanel(false);
    });
    regionNav.appendChild(btn);
  }
}

regionToggle.addEventListener('click', () => setRegionPanel(regionNav.hasAttribute('hidden')));
document.addEventListener('click', (e) => {
  if (regionNav.hasAttribute('hidden')) return;
  const t = e.target as Node;
  if (!regionNav.contains(t) && !regionToggle.contains(t)) setRegionPanel(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !regionNav.hasAttribute('hidden')) setRegionPanel(false);
});

function renderViewNav() {
  viewNav.innerHTML = '';
  for (const v of VIEWPOINTS) {
    const btn = document.createElement('button');
    btn.className = 'chip chip-view';
    btn.type = 'button';
    btn.textContent = v.name;
    btn.addEventListener('click', () => {
      map.flyTo({
        center: v.center,
        zoom: v.zoom,
        pitch: v.pitch,
        bearing: v.bearing,
        speed: 0.9,
        curve: 1.42,
        essential: true,
      });
    });
    viewNav.appendChild(btn);
  }
}

renderRegionNav();
renderViewNav();
subtitleEl.textContent = initial.blurb;
regionToggleLabel.textContent = initial.name;

// Expose for debugging in the console.
const dbg = window as unknown as { __map?: MlMap; __flight?: ReturnType<typeof createFlightController> };
dbg.__map = map;
dbg.__flight = flight;
