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
const viewNav = document.getElementById('view-nav')!;

// Optional absolute base for tiles stored in object storage (e.g. Cloudflare R2).
// Set VITE_TILES_BASE at build time, e.g. https://tiles.example.com
const TILES_BASE = ((import.meta.env.VITE_TILES_BASE as string | undefined) ?? '').replace(/\/+$/, '');

function tileUrl(region: Region): string {
  const rel = region.tiles!;
  return TILES_BASE ? `${TILES_BASE}/${rel}` : new URL(rel, window.location.href).href;
}

const initial = REGIONS.find((r) => r.status === 'ready') ?? REGIONS[0];
const overviewUrl = new URL('overview.geojson', window.location.href).href;
const countryUrl = TILES_BASE
  ? `${TILES_BASE}/tiles/tanzania.pmtiles`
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

const flight = createFlightController(map, {
  subtitleEl,
  onEnter: () => popup.remove(),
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

function renderRegionNav() {
  regionNav.innerHTML = '';
  for (const region of REGIONS) {
    const btn = document.createElement('button');
    btn.className = `chip${region.status === 'ready' ? ' chip-ready' : ''}`;
    btn.type = 'button';
    btn.disabled = region.status !== 'ready';
    btn.title = region.blurb;
    btn.innerHTML = `<span class="chip-dot"></span>${esc(region.name)}${
      region.status === 'ready' ? '' : '<span class="chip-badge">soon</span>'
    }`;
    btn.addEventListener('click', () => {
      if (region.status !== 'ready') return;
      subtitleEl.textContent = region.blurb;
      map.flyTo({
        center: region.center,
        zoom: region.zoom,
        pitch: region.pitch,
        bearing: region.bearing,
        speed: 0.8,
        curve: 1.4,
        essential: true,
      });
    });
    regionNav.appendChild(btn);
  }
}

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

// Expose for debugging in the console.
const dbg = window as unknown as { __map?: MlMap; __flight?: ReturnType<typeof createFlightController> };
dbg.__map = map;
dbg.__flight = flight;
